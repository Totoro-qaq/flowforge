import { runAgentRoute } from '@/agents/http'
import { generateAppSpec } from '@/agents/architect'
import { ArchitectInputSchema } from '@/domain/app-spec'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request) {
  return runAgentRoute({
    request,
    schema: ArchitectInputSchema,
    handler: async (input, context) => {
      const result = await generateAppSpec(input, context.signal)
      return result
    },
  })
}
