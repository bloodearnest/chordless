/**
 * A team space's live room: the Durable Object that holds the sockets of the devices that are live
 * (live-relay.ts, docs/LIVE_SYNC.md), which carry only "something changed". One object per space,
 * named by the space's id. It keeps **no storage**: who the space's members are is in D1
 * (team-state.ts), asked when a socket sends. It is a Durable Object only because a WebSocket that
 * hibernates must be held by one.
 */
/* v8 ignore start -- needs `cloudflare:workers`: only workerd has it (worker.node.test.ts runs it there, unmeasured) */
import { DurableObject, type DurableObjectState } from 'cloudflare:workers'
import { hereFrame, LIVE_PROTOCOL, PING, PONG } from '../../src/js/sync/live-protocol.ts'
import { roleIn } from './church-team-live.ts'
import type { D1Db } from './d1.ts'
import type { Env } from './env.ts'
import { identityKey } from './identity.ts'
import { countOn, judge, type LiveAttachment } from './live-relay.ts'

export class TeamRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // The pages' pings are answered by the runtime without waking the object: a socket that is quiet
    // costs nothing, and a page can tell a dead one (no answer) from a quiet one
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))
  }

  /**
   * A device going live: the Worker has settled who it is (team-live.ts) and passes that in a
   * header, which a browser's request never reaches this object with. The socket is accepted for
   * hibernation: the object is out of memory between messages, and the socket's attachment (which
   * account, in which space) is all that is known of it.
   */
  fetch(request: Request): Response {
    const who = request.headers.get('X-Live-Identity')
    if (request.headers.get('Upgrade') !== 'websocket' || !who) {
      return new Response('Expected a live socket', { status: 426 })
    }
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment(JSON.parse(who) satisfies LiveAttachment)
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { 'Sec-WebSocket-Protocol': LIVE_PROTOCOL },
    })
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    // (the role is the space's now, not the one the socket was opened with: a member who was
    // removed or demoted is refused at once, whether or not their socket has been closed yet)
    const who = ws.deserializeAttachment() as LiveAttachment
    const role = this.env.DB ? await roleIn(this.env.DB as D1Db, who) : null
    const verdict = role ? judge(role, message) : { close: 1008, reason: 'Not a member' }
    if (typeof verdict === 'object' && 'open' in verdict) {
      // (a device opened a setlist: the one it had open, if any, and this one are counted again)
      ws.serializeAttachment({ ...who, setlist: verdict.open } satisfies LiveAttachment)
      this.#tellHere([who.setlist, verdict.open])
      return
    }
    if (verdict !== 'relay') {
      ws.close(verdict.close, verdict.reason)
      return
    }
    // (what is relayed is what was checked: `judge` only lets a frame of one of the two shapes through)
    for (const other of this.ctx.getWebSockets()) if (other !== ws) other.send(message)
  }

  webSocketClose(ws: WebSocket, code: number): void {
    // (a close the other end started is answered, or the socket lingers)
    ws.close(code === 1005 ? 1000 : code)
    // (it may still be listed while it closes: it is not counted)
    this.#tellHere([(ws.deserializeAttachment() as LiveAttachment).setlist], ws)
  }

  /** Tell the devices that have each of these setlists open how many there are (the sockets that are still there, not `except`) */
  #tellHere(setlists: (string | undefined)[], except?: WebSocket): void {
    const sockets = this.ctx.getWebSockets().filter(ws => ws !== except)
    const attachments = sockets.map(ws => ws.deserializeAttachment() as LiveAttachment)
    for (const setlist of new Set(setlists)) {
      if (!setlist) continue
      const n = countOn(attachments, setlist)
      for (const [i, ws] of sockets.entries()) {
        if (attachments[i].setlist === setlist) ws.send(hereFrame({ setlist, n }))
      }
    }
  }

  /** Close the live sockets of an account (`provider:sub`), or all of them: the next connect is asked again */
  dropSockets(identity?: string): void {
    for (const ws of this.ctx.getWebSockets()) {
      const who = ws.deserializeAttachment() as LiveAttachment
      if (!identity || identityKey(who) === identity) ws.close(1008, 'Membership changed')
    }
  }
}
/* v8 ignore stop */
