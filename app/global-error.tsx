"use client"

type GlobalErrorProps = {
  error: Error & { digest?: string }
  reset: () => void
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  console.error(error)

  return (
    <html lang="zh-CN">
      <body>
        <main className="stage" aria-labelledby="global-error-title">
          <section className="error-banner" role="alert">
            <span className="error-banner__icon" aria-hidden="true">
              ✕
            </span>
            <div className="error-banner__body">
              <h1 id="global-error-title" className="error-banner__title">
                应用暂时无法继续
              </h1>
              <p className="error-banner__desc">
                当前请求未能完成。请重新尝试，已保存的本地项目和数据不会因此被删除。
              </p>
              <button type="button" className="error-banner__retry" onClick={reset}>
                重新尝试
              </button>
            </div>
          </section>
        </main>
      </body>
    </html>
  )
}
