import VisorKit

extension AppModel {
  func showConversation(_ key: String) { show(routes(toConversation: key)) }

  func routes(toConversation key: String, from place: Place? = nil) -> [Route] {
    if let place, [.chats, .work].contains(SidebarGroup.Scope(place)) { return place.path + [.conversation(key)] }

    let place: Place? = conversation(key).map { $0.isChat ? .chats : .work }

    return (place?.path ?? []) + [.conversation(key)]
  }

  func showNeed(_ row: NeedRow) {
    if row.instance != nil { return openNeed(row) }

    if let key = row.conversation { return showConversation(key) }

    if let routes = row.link?.routes { show(routes) }
  }
}
