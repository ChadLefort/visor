import SwiftUI
import VisorKit

struct BotPage: View {
  enum Tab: String, CaseIterable {
    case crons, heartbeat, persona, voice, connectors
  }

  @State private var tab = Tab.crons

  var body: some View {
    BotFrame(tab: $tab) {
      switch tab {
      case .crons: CronsView()
      case .heartbeat: HeartbeatSettingsView { HeartbeatSections(store: $0) }
      case .persona: PersonaView()
      case .voice: VoiceView()
      case .connectors: ConnectorsView()
      }
    }
    .pageTitle("Bot")
  }
}

struct BotGhost: View {
  var body: some View { BotFrame(tab: .constant(.crons)) { CronsGhost() } }
}

private struct BotFrame<Content: View>: View {
  @ShownDashboard private var dashboard
  @Binding var tab: BotPage.Tab
  @ViewBuilder let content: Content

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      VStack(alignment: .leading, spacing: Space.lg) {
        BotStatus()
        BotTabs(selection: $tab, choices: BotPage.Tab.allCases.map(choice))
      }
      .padding(.top, DesktopPage.top)
      .padding(.bottom, Space.xxs)
      .pageColumnWidth()

      Group { content }.frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }

  private func choice(_ tab: BotPage.Tab) -> BotTabs.Choice {
    switch tab {
    case .crons:
      BotTabs.Choice(
        value: tab, title: "Crons", symbol: "calendar.badge.clock",
        count: dashboard?.crons.flatMap { $0.isEmpty ? nil : $0.count })
    case .heartbeat: BotTabs.Choice(value: tab, title: "Heartbeat", symbol: "waveform.path.ecg")
    case .persona: BotTabs.Choice(value: tab, title: "Persona", symbol: "sparkles")
    case .voice: BotTabs.Choice(value: tab, title: "Voice", symbol: "waveform")
    case .connectors: BotTabs.Choice(value: tab, title: "Connectors", symbol: "powerplug")
    }
  }
}

private struct BotStatus: View {
  @ShownDashboard private var dashboard

  var body: some View {
    let crons = dashboard?.crons ?? []

    HStack(spacing: Space.xs) {
      if let dashboard {
        let discord = dashboard.discord

        pill(
          discord.map(Self.label) ?? "Discord not set up", mark: "Brand-Discord",
          tint: discord?.error != nil ? Palette.red : discord?.connected == true ? Palette.accent : Palette.muted)

        if let home = dashboard.homeAssistant {
          pill(
            home.connected == true ? "Home Assistant connected" : "Can't reach Home Assistant",
            mark: "Brand-HomeAssistant", tint: home.connected == true ? Palette.accent : Palette.red)
        }
      }

      if dashboard != nil {
        pill(
          crons.isEmpty ? "No crons yet" : "\(crons.filter(\.isEnabled).count) of \(crons.count) crons on", mark: nil,
          tint: Palette.muted)
      }
    }
  }

  private static func label(_ discord: DiscordSettings.Status) -> String {
    if discord.error != nil { return "Discord didn't connect" }

    return discord.connected ? "On Discord as \(discord.bot ?? "Visor")" : "Connecting to Discord"
  }

  private func pill(_ text: String, mark: String?, tint: Color) -> some View {
    HStack(spacing: 6) {
      if let mark {
        Image(mark).renderingMode(.template).resizable().scaledToFit().frame(width: 14, height: 14)
      }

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

struct BotHeading: View {
  let title: String
  let about: String

  var body: some View {
    Section {
      VStack(alignment: .leading, spacing: Space.xxs) {
        Text(title).font(.system(size: 20, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
        Text(about).font(.system(size: 14)).foregroundStyle(Palette.muted)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
    .settingsBare()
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
          .frame(height: ControlHeight.regular - Space.xxs * 2)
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
    .padding(Space.xxs)
    .controlGlass(in: .capsule)
    .fixedSize()
  }
}
