import Foundation

extension QueryStore {
  public func dashboardChanged(from old: Dashboard?, to new: Dashboard) {
    guard let old else { return }

    if old.todos != new.todos {
      Log.query.debug("live invalidation reason=todos")
      invalidate(TodosService.root)
    }

    if old.crons != new.crons {
      Log.query.debug("live invalidation reason=crons")
      invalidate(BotService.overview.key)
    }

    if old.archivedCount != new.archivedCount {
      Log.query.debug("live invalidation reason=archived")
      invalidate(ChatsService.root.appending("archived"))
    }

    if Self.linkedPulls(old) != Self.linkedPulls(new) {
      Log.query.debug("live invalidation reason=pulls")
      invalidate(GitHubService.pullsRoot)
    }

    let updated = Dictionary(old.conversations.map { ($0.key, $0.updatedAt) }) { first, _ in first }

    for item in new.conversations where updated[item.key] != item.updatedAt {
      Log.query.debug("live invalidation reason=conversation key=\(item.key, privacy: .public)")
      invalidate(ChatsService.conversation(item.key))
    }
  }

  private static func linkedPulls(_ dashboard: Dashboard) -> Set<String> {
    Set(dashboard.conversations.flatMap { $0.pulls.map(\.url) })
  }
}
