public enum TranscriptTrim {
  /// The built rows a transcript nobody sees can do without: all but those near where it's scrolled to, which it
  /// shows again first, and those holding the focus or a selection. The farthest go first.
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
