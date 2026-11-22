extension Ticket {
  /// A run's key and stage, under its title wherever it shows as running; a chat has neither.
  public var runningDetail: String {
    [shownKey, isChat ? nil : stageName].compactMap { $0 }.joined(separator: " · ")
  }
}
