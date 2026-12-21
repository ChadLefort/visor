import VisorKit

extension AppModel {
  func showConversation(_ key: String, from place: Place? = nil) {
    guard let place, [.chats, .work].contains(SidebarGroup.Scope(place)) else {
      return show(routes(toConversation: key))
    }

    show(place.path + [.conversation(key)])
  }

  func routes(toConversation key: String) -> [Route] {
    let place: Place? = conversation(key).map { $0.isChat ? .chats : .work }

    return (place?.path ?? []) + [.conversation(key)]
  }

  func showNeed(_ row: NeedRow, from place: Place? = nil) {
    if row.instance != nil { return openNeed(row) }

    if let key = row.conversation { return showConversation(key, from: place) }

    if let routes = row.link?.routes { show(routes) }
  }
}
