import { generateProductPlan } from '@/agents/planner'
import { runAgentRoute } from '@/agents/http'
import { PlannerInputSchema } from '@/domain/product-plan'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request) {
  return runAgentRoute({
    request,
    schema: PlannerInputSchema,
    handler: async (input, context) => {
      const result = await generateProductPlan(input, context.signal)
      return result
    },
  })
}
