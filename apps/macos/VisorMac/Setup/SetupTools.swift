import SwiftUI
import VisorKit

struct SetupTools: View {
  @Environment(AppModel.self) private var app
  let draft: SetupDraft
  @State private var copilot = CopilotServerModel()

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      HStack(spacing: Space.md) {
        if let needed = draft.tools.value?.needed {
          Text("\(needed.filter(\.ready).count) of \(needed.count) needed ready")
            .font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)
        }

        Spacer(minLength: Space.md)

        Button("Check again", systemImage: "arrow.clockwise") { Task { await checkAgain() } }
          .buttonStyle(BoardButtonStyle())
          .disabled(draft.tools.loading)
      }

      if let linked = draft.linked {
        Text(
          linked.addToPath.map {
            "Linked \(linked.path). Add \($0.line) to \($0.profile), then open a new Terminal window."
          } ?? "Linked \(linked.path). Open a new Terminal window to use it."
        )
        .font(.system(size: 13)).foregroundStyle(Palette.green).textSelection(.enabled)
      }

      SetupCard(draft.tools.value ?? []) { check in
        SetupToolRow(check: check) { await link(check) }
      }
      .overlay { SetupLoading(resource: draft.tools) }

      if copilot.visible(offerDownload: true) {
        VStack(alignment: .leading, spacing: Space.sm) {
          SettingsLabel(
            title: "GitHub Copilot",
            detail: "Optional. Suggestions as you type in the editor. Sends what you type to GitHub.")
          CopilotServerRow(model: copilot)
        }
        .padding(.horizontal, Space.xl)
        .padding(.vertical, Space.md)
        .boardCard()
      }
    }
    .task { await check() }
    .task { await copilot.load(client: app.client) }
  }

  private func check() async { await draft.tools.load(app.client) { try await $0.setupTools() } }

  private func checkAgain() async {
    async let tools: Void = app.loadTools()

    await check()
    await tools
  }

  private func link(_ check: ToolCheck) async {
    await app.attempt("Couldn't link \(check.copy.name)") { client in
      draft.linked = try await client.linkSetupTool(check.tool)
      draft.tools.set(try await client.setupTools())
    }
  }
}

private struct SetupToolRow: View {
  let check: ToolCheck
  let link: () async -> Void

  var body: some View {
    HStack(alignment: .top, spacing: Space.md) {
      mark.frame(width: 24, height: 24)

      VStack(alignment: .leading, spacing: 3) {
        HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
          Text(check.copy.name).font(.system(size: 14.5, weight: .semibold)).foregroundStyle(Palette.text)
            .fixedSize()

          if let version = check.version {
            Text(version).font(.mono(12)).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.middle)
          }
        }

        ForEach([check.copy.purpose, check.copy.optional].compactMap(\.self), id: \.self) {
          Text($0).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
            .fixedSize(horizontal: false, vertical: true)
        }

        if let fix = check.fix, !check.ready { SetupCommand(command: fix).padding(.top, Space.xxs) }

        if check.linkable == true {
          Button("Use in Terminal too", systemImage: "terminal") { Task { await link() } }
            .buttonStyle(BoardButtonStyle())
            .padding(.top, Space.xxs)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      Text(status).font(.system(size: 12, weight: .semibold)).foregroundStyle(tone)
        .padding(.horizontal, Space.sm).frame(height: 26)
        .background(tone.opacity(0.14), in: .capsule)
        .fixedSize()
    }
    .padding(.vertical, Space.xs)
  }

  @ViewBuilder
  private var mark: some View {
    switch check.tool {
    case "gh": BrandMark.github.image.resizable().renderingMode(.template).scaledToFit().foregroundStyle(Palette.text)
    case "jira": BrandMark.jira.image.resizable().renderingMode(.template).scaledToFit().foregroundStyle(Palette.text)
    case "visor": MascotMark(halo: 0)
    default:
      Image(systemName: "point.3.connected.trianglepath.dotted").font(.system(size: 17)).foregroundStyle(Palette.muted)
    }
  }

  private var status: String {
    if !check.installed { return "Not installed" }

    if check.signedIn == false { return "Signed out" }

    return check.bundled == true ? "From the app" : "Ready"
  }

  private var tone: Color {
    if !check.installed { return check.copy.optional == nil ? Palette.red : Palette.muted }

    return check.signedIn == false ? Palette.yellow : Palette.green
  }
}

private struct SetupCommand: View {
  let command: String

  var body: some View {
    HStack(spacing: Space.xs) {
      Text(command).font(.mono(12.5)).foregroundStyle(Palette.text).textSelection(.enabled).lineLimit(1)
        .truncationMode(.middle)
        .padding(.horizontal, Space.sm)
        .frame(height: 28)
        .background(Palette.text.opacity(0.07), in: .rect(cornerRadius: 8))

      Button("Copy command", systemImage: "square.on.square") { Clipboard.copy(command) }
        .labelStyle(.iconOnly)
        .buttonStyle(QuietButtonStyle())
        .hint("Copy command")
    }
  }
}
