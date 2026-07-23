import { EXAMPLE_PROMPTS } from './dashboard-lib'

type ExamplePromptListProps = {
  /** 点击示例只填充 Composer，不自动提交（§4.3 约束）。 */
  onPick: (prompt: string) => void
}

/** ExamplePromptList（§4.4）：固定三张卡，点击填入。 */
export function ExamplePromptList({ onPick }: ExamplePromptListProps) {
  return (
    <>
      <h2 className="section-title">不知道从哪开始？试试这些</h2>
      <div className="examples">
        {EXAMPLE_PROMPTS.map((example) => (
          <button
            key={example.title}
            type="button"
            className="example-card"
            aria-label={`填入示例：${example.prompt}`}
            onClick={() => onPick(example.prompt)}
          >
            <div className="example-card__icon" aria-hidden="true">
              {example.icon}
            </div>
            <div className="example-card__title">{example.title}</div>
            <div className="example-card__desc">{example.description}</div>
            <div className="example-card__go">点击填入 →</div>
          </button>
        ))}
      </div>
    </>
  )
}
