import { z } from 'zod'
import { PAD_FILE_KEYS } from '../../src/js/media/pad-keys.ts'
import { audioContent, json } from './api-contract.ts'
import type { LibraryOperation } from './library-api.ts'
import { padContext, publishPads, stagePad } from './library-pads.ts'
import { audioErrors, padRoutes, setBody, setResponses } from './team-pads.ts'

const hash = z.string().regex(/^[a-f0-9]{64}$/)
const publish = setBody
  .extend({ files: z.array(hash).length(PAD_FILE_KEYS.length), expected: z.string().nullable() })
  .meta({ id: 'PublishPads' })
export const padOperations: LibraryOperation[] = [
  ...padRoutes.map<LibraryOperation>(route => ({
    ...route,
    handler: input => route.handler(padContext(input), input.request, input.params),
  })),
  {
    method: 'post',
    path: '/pads/stage',
    operationId: { libraries: 'stageLibraryPad', teams: 'stageTeamPad' },
    handler: stagePad,
    request: { body: { required: true, content: audioContent } },
    responses: {
      ...audioErrors,
      200: { description: 'Staged audio hash', content: json(z.strictObject({ hash })) },
    },
  },
  {
    method: 'post',
    path: '/pads/publish',
    operationId: { libraries: 'publishLibraryPads', teams: 'publishTeamPads' },
    handler: publishPads,
    request: { body: { required: true, content: json(publish) } },
    responses: setResponses,
  },
]
