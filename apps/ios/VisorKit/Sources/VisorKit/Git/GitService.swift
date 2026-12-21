import Foundation

public enum GitService {
  public static func commit(_ target: GitTarget, _ hash: String) -> Query<GitResolvedCommit?> {
    Query(
      QueryKey("git", "commit", target.query.key, target.query.value, hash),
      fresh: Contract.shared.queryTiming.lookups.fresh
    ) { client in try await client.gitResolve(target, [hash]).commits[hash] }
  }

  public static func status(_ target: GitTarget) -> Query<GitStatus> {
    .get(
      QueryKey("git", "status", target.query.key, target.query.value), VisorClient.gitPath(\.status, target),
      saved: false)
  }

  public static func history(_ target: GitTarget, _ filters: GitHistoryFilters) -> PagedQuery<GitGraphPage> {
    PagedQuery(
      QueryKey(
        "git", "history", target.query.key, target.query.value,
        filters.pairs.map { "\($0.0)=\($0.1)" }.joined(separator: "&")),
      // oxlint-disable-next-line visor/comments -- the server answers 409 when the cursor expired or refs moved
      expired: { $0.status == 409 }, next: \.cursor,
      read: { client, cursor in
        try await client.git(
          \.graph, target,
          [("scope", "branch"), ("lanes", String(VisorClient.gitLanes))] + filters.pairs
            + (cursor.map { [("cursor", $0)] } ?? []))
      })
  }
}
