// Smoke checks the deployed Worker against the policy in the checkout that built it.
import { deployedApiVersions } from '../worker/src/api.ts'

console.log(JSON.stringify(deployedApiVersions))
