import VisorKit

extension SettingsStore {
  var railOff: [String] { value(.sidebarOff)?.array?.compactMap(\.string) ?? [] }

  var railOrder: [String] { Rail.arranged(value(.sidebarOrder)?.array?.compactMap(\.string)) }

  func saveRail(_ order: [String], app: AppModel) async {
    await save(app.queries, now: [.sidebarOrder: .array(Rail.saved(order).map(JSONValue.string))])
    await app.live.refresh()
  }

  func turn(_ view: String, on: Bool, app: AppModel) async {
    await load(app.queries)

    let next = on ? railOff.filter { $0 != view } : railOff + [view]

    await save(
      app.queries, now: next.isEmpty ? [:] : [.sidebarOff: .array(next.map(JSONValue.string))],
      remove: next.isEmpty ? [.sidebarOff] : [])
    await app.live.refresh()
  }
}
