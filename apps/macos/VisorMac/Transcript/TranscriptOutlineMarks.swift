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

  func current(at reading: Int) -> Int? {
    var low = 0
    var high = indices.count

    while low < high {
      let mid = (low + high) / 2

      if indices[mid] <= reading { low = mid + 1 } else { high = mid }
    }

    return low > 0 ? indices[low - 1] : indices.first
  }
}
