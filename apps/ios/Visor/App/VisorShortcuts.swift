import AppIntents

/// "Talk to Visor" for Siri and Spotlight.
struct VisorShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: TalkToVisorIntent(),
      phrases: ["Talk to \(.applicationName)", "Ask \(.applicationName)"],
      shortTitle: "Talk to Visor",
      systemImageName: "waveform")

    AppShortcut(
      intent: OpenNeedsYouIntent(),
      phrases: ["What needs me in \(.applicationName)", "Open \(.applicationName) Needs you"],
      shortTitle: "Needs you",
      systemImageName: "tray")
  }
}
