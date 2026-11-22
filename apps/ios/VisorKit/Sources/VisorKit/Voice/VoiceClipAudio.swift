extension VoiceClip {
  /// Where a clip's sound is read from.
  public static func audioPath(_ id: String) -> String { path(VisorClient.escape(id)) + "/audio" }
}
