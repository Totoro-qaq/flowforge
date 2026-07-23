/** 文字 Logo（§1.2）：菱形 SVG + FlowForge，纯 CSS/文字，无图片。 */
export function BrandLogo() {
  return (
    <span className="brand-logo">
      <svg className="brand-logo__mark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2 L22 12 L12 22 L2 12 Z" />
      </svg>
      <span className="brand-logo__word">FlowForge</span>
    </span>
  )
}
