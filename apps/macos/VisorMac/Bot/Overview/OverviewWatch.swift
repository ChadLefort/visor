import SwiftUI
import VisorKit

struct OverviewWatch: View {
  @Environment(AppModel.self) private var app
  let words: String?
  let loading: Bool
  let canCheck: Bool
  let open: (Connector) -> Void
  @State private var checking = false
  @State private var creating = false

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: Space.lg) {
        about
        Spacer(minLength: Space.lg)
        actions
      }

      VStack(alignment: .leading, spacing: Space.md) {
        about
        actions
      }
    }
    .sheet(isPresented: $creating) { MacCronEditor(cron: nil).failureAlert() }
  }

  private var about: some View {
    HStack(spacing: Space.lg) {
      StillMascot(size: 72)

      VStack(alignment: .leading, spacing: Space.xxs) {
        if let words {
          Text(words).font(.mono(26, weight: .light)).foregroundStyle(Palette.text)
            .accessibilityAddTraits(.isHeader)
        } else if loading {
          Text("On watch until 9 PM.").font(.mono(26, weight: .light)).ghost(label: "Loading what Visor is up to")
        }

        OverviewReach(open: open)
      }
    }
  }

  private var actions: some View {
    HStack(spacing: Space.xs) {
      Button("Check now") { Task { await check() } }.buttonStyle(BoardButtonStyle()).disabled(checking || !canCheck)
      Button("New cron", systemImage: "plus") { creating = true }.buttonStyle(BoardButtonStyle(prominent: true))
    }
    .fixedSize()
  }

  private func check() async {
    checking = true
    defer { checking = false }

    if await app.attempt("Couldn't check now", { try await $0.checkHeartbeat() }) != nil {
      app.queries.invalidate(BotService.overview.key)
    }
  }
}

private struct OverviewReach: View {
  @Environment(AppModel.self) private var app
  let open: (Connector) -> Void

  var body: some View {
    let discord = app.read(.discord)
    let home = app.read(.homeAssistant)

    WrappingRow(spacing: Space.xxs, lineSpacing: Space.xxs) {
      if discord.loading || home.loading {
        Text("Reach Visor on Discord.").ghost()
      } else {
        if let words = words(
          discord: discord.value?.connection.state == .on,
          voice: home.value?.connection.state == .on && home.value?.values["voiceKeySet"]?.bool == true)
        {
          Text(words)
        } else if discord.value?.connection.state == .off {
          link("Connect Discord", to: .discord)
          Text("to reach Visor away from the app.")
        }

        if let broken = app.problems(BotPage.connectors).first {
          Text(app.read(broken).value?.problem ?? "")
          link("Fix \(broken.name)", to: broken)
        }
      }
    }
    .font(.desk(.body))
    .foregroundStyle(Palette.muted)
  }

  private func words(discord: Bool, voice: Bool) -> String? {
    if discord, voice { return "Reach Visor on Discord or out loud through Home Assistant." }
    if discord { return "Reach Visor on Discord." }

    return voice ? "Reach Visor out loud through Home Assistant." : nil
  }

  private func link(_ title: String, to connector: Connector) -> some View {
    Button(title) { open(connector) }.buttonStyle(.plain).foregroundStyle(Palette.accent).pointerStyle(.link)
  }
}
