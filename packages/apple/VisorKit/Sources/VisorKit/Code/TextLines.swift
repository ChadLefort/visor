extension StringProtocol {
  // oxlint-disable-next-line visor/comments -- Swift reads a Windows line ending as one character
  /// The text's lines, without their endings. Splitting at `"\n"` leaves lines with Windows endings in one piece,
  /// since Swift counts `"\r\n"` as a character of its own.
  public var textLines: [SubSequence] {
    split(omittingEmptySubsequences: false) { $0 == "\n" || $0 == "\r\n" }
  }
}
