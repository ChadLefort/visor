extension PullFilesModel.Row: DiffRow {
  var part: DiffPart {
    switch content {
    case .hunk(let header): .hunk(header)
    case .line(let line, let index): .line(line, index: index)
    case .thread, .pending: .note
    }
  }
}
