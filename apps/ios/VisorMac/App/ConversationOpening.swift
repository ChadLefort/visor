import VisorKit

extension AppModel {
  func showConversation(_ key: String) {
    let place: Place? = conversation(key).map { $0.isChat ? .chats : .work }

    show((place?.path ?? []) + [.conversation(key)])
  }

  func showNeed(_ row: NeedRow) {
    if row.instance != nil { return openNeed(row) }

    if let key = row.conversation { return showConversation(key) }

    if let routes = row.link?.routes { show(routes) }
  }
}
