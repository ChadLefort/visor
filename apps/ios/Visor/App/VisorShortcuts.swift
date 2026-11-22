import AppIntents

/// What Siri does by voice with no setup, and Spotlight offers.
struct VisorShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: TalkToVisorIntent(),
      phrases: ["Talk to \(.applicationName)", "Ask \(.applicationName)"],
      shortTitle: "Talk to Visor",
      systemImageName: "waveform")

    AppShortcut(
      intent: NeedsYouIntent(),
      phrases: [
        "What needs me in \(.applicationName)", "What's waiting for me in \(.applicationName)",
        "Check \(.applicationName) Needs you",
      ],
      shortTitle: "What Needs You",
      systemImageName: "tray")

    AppShortcut(
      intent: OpenNeedsYouIntent(),
      phrases: ["Open \(.applicationName) Needs you"],
      shortTitle: "Open Needs You",
      systemImageName: "tray.full")

    AppShortcut(
      intent: StartChatIntent(),
      phrases: [
        "Start a \(.applicationName) chat", "Start a chat in \(.applicationName)", "New \(.applicationName) chat",
      ],
      shortTitle: "Start a Chat",
      systemImageName: "plus.bubble")

    AppShortcut(
      intent: ConversationStatusIntent(),
      phrases: [
        "How's \(\.$target) doing in \(.applicationName)", "Check \(\.$target) in \(.applicationName)",
        "How's my \(.applicationName) run doing",
      ],
      shortTitle: "Check a Run",
      systemImageName: "gauge.with.dots.needle.50percent")

    AppShortcut(
      intent: ApproveConversationIntent(),
      phrases: ["Approve \(\.$target) in \(.applicationName)", "Approve in \(.applicationName)"],
      shortTitle: "Approve",
      systemImageName: "checkmark.shield")
  }
}
