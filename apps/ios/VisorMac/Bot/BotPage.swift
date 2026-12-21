import SwiftUI
import VisorKit

struct BotPage: View {
  enum Tab: String, CaseIterable {
    case crons, heartbeat, persona, voice, connectors
  }

  @Environment(AppModel.self) private var app
  @State private var tab: Tab

  init() {
    #if DEBUG
      // oxlint-disable-next-line visor/comments -- -botTab is passed by the screenshot capture scripts
      _tab = State(initialValue: UserDefaults.standard.string(forKey: "botTab").flatMap(Tab.init) ?? .crons)
    #else
      _tab = State(initialValue: .crons)
    #endif
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      VStack(alignment: .leading, spacing: Space.lg) {
        BotStatus()
        BotTabs(selection: $tab, choices: Tab.allCases.map(choice))
      }
      .padding(.top, DesktopPage.top)
      .padding(.bottom, Space.xxs)
      .pageColumnWidth()

      Group {
        switch tab {
        case .crons: CronsView()
        case .heartbeat: HeartbeatSettingsView()
        case .persona: PersonaView()
        case .voice: VoiceView()
        case .connectors: ConnectorsView()
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      #if DEBUG
        .debugScrollOffset()
      #endif
    }
    .pageTitle("Bot")
  }

  private func choice(_ tab: Tab) -> BotTabs.Choice {
    switch tab {
    case .crons:
      BotTabs.Choice(value: tab, title: "Crons", symbol: "calendar.badge.clock", count: app.dashboard?.crons?.count)
    case .heartbeat: BotTabs.Choice(value: tab, title: "Heartbeat", symbol: "waveform.path.ecg")
    case .persona: BotTabs.Choice(value: tab, title: "Persona", symbol: "sparkles")
    case .voice: BotTabs.Choice(value: tab, title: "Voice", symbol: "waveform")
    case .connectors: BotTabs.Choice(value: tab, title: "Connectors", symbol: "powerplug")
    }
  }
}

private struct BotStatus: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    let crons = app.dashboard?.crons ?? []

    HStack(spacing: Space.xs) {
      if let home = app.dashboard?.homeAssistant {
        pill(
          home.connected == true ? "Home Assistant connected" : "Home Assistant not connected", symbol: "house",
          tint: home.connected == true ? Palette.accent : Palette.muted)
      }

      if !crons.isEmpty {
        pill("\(crons.filter(\.isEnabled).count) of \(crons.count) crons on", symbol: nil, tint: Palette.muted)
      }
    }
  }

  private func pill(_ text: String, symbol: String?, tint: Color) -> some View {
    HStack(spacing: 6) {
      if let symbol { Image(systemName: symbol).font(.system(size: 11, weight: .semibold)) }
      Text(text)
    }
    .font(.system(size: 13))
    .foregroundStyle(tint)
    .padding(.horizontal, 10)
    .frame(height: 26)
    .background(tint.opacity(0.08), in: .capsule)
    .overlay { Capsule().strokeBorder(Palette.borderSubtle) }
  }
}

struct BotTabs: View {
  struct Choice {
    let value: BotPage.Tab
    let title: String
    let symbol: String
    var count: Int?
  }

  @Binding var selection: BotPage.Tab
  let choices: [Choice]
  @Namespace private var thumb
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    ViewThatFits(in: .horizontal) {
      tabs(titled: true)
      tabs(titled: false)
    }
    .vimTabs($selection, among: choices.map(\.value))
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Bot sections")
  }

  private func tabs(titled: Bool) -> some View {
    HStack(spacing: 0) {
      ForEach(choices, id: \.value) { choice in
        let chosen = choice.value == selection

        Button {
          withAnimation(still ? nil : DeskMotion.enter) { selection = choice.value }
        } label: {
          HStack(spacing: 6) {
            Image(systemName: choice.symbol).font(.system(size: 12))
            if titled {
              Text(choice.title)
              if let count = choice.count { CountBubble(note: "\(count)") }
            }
          }
          .font(.system(size: 13.5, weight: chosen ? .medium : .regular))
          .foregroundStyle(chosen ? Palette.text : Palette.muted)
          .padding(.horizontal, Space.md)
          .frame(height: 32)
          .background {
            if chosen { Capsule().fill(Palette.text.opacity(0.12)).matchedGeometryEffect(id: "thumb", in: thumb) }
          }
          .contentShape(.capsule)
        }
        .buttonStyle(.plain)
        .hint(choice.title, shown: !titled)
        .accessibilityAddTraits(chosen ? .isSelected : [])
      }
    }
    .padding(3)
    .controlGlass(in: .capsule)
    .fixedSize()
  }
}
