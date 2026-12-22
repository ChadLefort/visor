import VisorKit

extension SettingsStore {
  var railOff: [String] { names(.sidebarOff) }

  var railOrder: [String] { Rail.arranged(value(.sidebarOrder)?.array?.compactMap(\.string)) }

  func saveRail(_ order: [String], app: AppModel) async {
    await save(app.queries, now: [.sidebarOrder: .array(Rail.saved(order).map(JSONValue.string))])
    await app.live.refresh()
  }

  func turn(_ view: String, on: Bool, app: AppModel) async {
    await save(app.queries, view, in: .sidebarOff, included: !on)
    await app.live.refresh()
  }
}
