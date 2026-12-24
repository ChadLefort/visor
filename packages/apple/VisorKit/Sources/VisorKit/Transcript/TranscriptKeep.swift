/// Which transcripts out of view stay built, counted over every page of the app.
public struct TranscriptKeep<ID: Hashable> {
  // oxlint-disable-next-line visor/comments -- a transcript holds its rows as hosting views with their layers
  /// Going between two or three chats is the common case, and every transcript kept costs memory.
  public static var most: Int { 2 }

  public private(set) var resting: [ID] = []

  public init() {}

  /// Returns the ones that have to go for it, the one shown longest ago first.
  public mutating func rest(_ id: ID) -> [ID] {
    wake(id)
    resting.append(id)

    let gone = Array(resting.dropLast(Self.most))

    resting.removeFirst(gone.count)

    return gone
  }

  public mutating func wake(_ id: ID) { resting.removeAll { $0 == id } }
}
