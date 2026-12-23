import VisorKit

final class SeenAnswers {
  private var sent: Set<String> = []

  func open(_ key: String, in queries: QueryStore) {
    guard let item = queries[ChatsService.dashboard].value?.conversation(key), item.unseenCompletion == true,
      let completion = item.completion?.id
    else { return }

    read(key, completion: completion, in: queries)
  }

  func read(_ key: String, completion: String, in queries: QueryStore) {
    send(ChatsService.markSeen(key, completion: completion), "\(key) \(completion)", in: queries)
  }

  func open(
    _ row: NeedRow, in queries: QueryStore, on instance: @escaping @MainActor @Sendable () async throws -> VisorClient
  ) {
    guard let completion = row.completion else { return }

    send(
      ChatsService.markSeen(row, completion: completion, on: instance), "\(row.id) \(completion)", in: queries)
  }

  private func send(_ mutation: Mutation<CompletionView>, _ answer: String, in queries: QueryStore) {
    let id = "\(ObjectIdentifier(queries)) \(answer)"

    guard sent.insert(id).inserted else { return }

    // oxlint-disable-next-line visor/comments -- Task.immediate runs to the first suspension before returning
    // Runs the mutation's optimistic edit before this returns, so the row leaves in the click's own update.
    Task.immediate { [weak self] in
      let read = try? await queries.mutate(mutation)

      if read == nil { self?.sent.remove(id) }
    }
  }
}
