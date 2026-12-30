extension StringProtocol {
  // oxlint-disable-next-line visor/comments -- Swift reads a Windows line ending as one character, so splitting at a plain newline would leave those lines in one piece
  public var textLines: [SubSequence] {
    split(omittingEmptySubsequences: false) { $0 == "\n" || $0 == "\r\n" }
  }
}
