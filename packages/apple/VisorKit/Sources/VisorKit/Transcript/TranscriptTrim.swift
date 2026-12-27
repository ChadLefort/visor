public enum TranscriptTrim {
  public static func unneeded(
    _ built: [String], at index: [String: Int], near: Range<Int>, holding: Set<String>
  )
    -> [String]
  {
    built.filter { !holding.contains($0) }
      .compactMap { id in
        guard let row = index[id] else { return (id: id, far: Int.max) }

        return near.contains(row) ? nil : (id: id, far: max(near.lowerBound - row, row - near.upperBound + 1))
      }
      .sorted { $0.far > $1.far }
      .map(\.id)
  }
}
