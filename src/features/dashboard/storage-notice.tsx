/** StorageNotice（§4.18 Dashboard 版）：解释本地持久化范围。 */
export function StorageNotice() {
  return (
    <div className="storage-notice">
      <span className="storage-notice__icon" aria-hidden="true">
        ⛁
      </span>
      <span>
        项目、版本与应用数据仅保存在当前浏览器的 IndexedDB
        中；清除浏览器数据会删除它们。已生成的应用和本地数据可在当前浏览器离线操作；创建或修改应用仍需要连接 AI 服务。
      </span>
    </div>
  )
}
