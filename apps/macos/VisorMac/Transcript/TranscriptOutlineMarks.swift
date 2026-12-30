struct TranscriptOutlineMarks {
  private(set) var ids = Set<String>()
  private(set) var indices: [Int] = []

  mutating func take(_ next: Set<String>) -> Bool {
    guard next != ids else { return false }

    ids = next

    return true
  }

  mutating func place(in rows: [String]) {
    indices = ids.isEmpty ? [] : rows.indices.filter { ids.contains(rows[$0]) }
  }

  func current(at reading: Int) -> Int? { indices.last { $0 <= reading } ?? indices.first }
}
