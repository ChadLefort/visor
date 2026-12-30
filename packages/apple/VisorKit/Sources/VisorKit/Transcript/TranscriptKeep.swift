public struct TranscriptKeep<ID: Hashable> {
  // oxlint-disable-next-line visor/comments -- each transcript kept costs memory for its rows' hosting views and layers, and going between two or three chats is the common case
  public static var most: Int { 2 }

  public private(set) var resting: [ID] = []

  public init() {}

  public mutating func rest(_ id: ID) -> [ID] {
    wake(id)
    resting.append(id)

    let gone = Array(resting.dropLast(Self.most))

    resting.removeFirst(gone.count)

    return gone
  }

  public mutating func wake(_ id: ID) { resting.removeAll { $0 == id } }
}
