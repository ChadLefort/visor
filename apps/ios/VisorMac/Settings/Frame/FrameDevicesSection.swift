import SwiftUI
import VisorKit

struct FrameDevicesSection: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let view: FrameSettingsView
  @State private var revoking: FrameDevice?
  @State private var copiedLink = false

  var body: some View {
    Section {
      ForEach(view.devices) { device in
        PairedFrameRow(device: device, layout: view.layout, model: model) { revoking = device }
      }

      browserRow

      ForEach(view.voice) { satellite in
        voiceRow(satellite)
      }
    } header: {
      Text("Where it shows")
    }
    .settingsSpan()
    .confirmationDialog(
      "Revoke \(revoking?.name ?? "")?",
      isPresented: $revoking.shown(),
      titleVisibility: .visible,
      presenting: revoking
    ) { device in
      Button("Revoke", role: .destructive) { Task { await model.revoke(device, app) } }
    } message: { _ in
      Text("The frame stops showing Visor at once. Pairing it again needs a new setup code.")
    }
  }

  private var browserRow: some View {
    HStack(spacing: Space.md) {
      Image(systemName: "globe")
        .font(.system(size: 16))
        .foregroundStyle(Palette.muted)
        .frame(width: 28)

      VStack(alignment: .leading, spacing: 3) {
        Text("Any signed-in browser").font(.system(size: 14.5, weight: .medium)).foregroundStyle(Palette.text)
        Text("A tablet or a second screen opens the same dashboard at \(FrameRules.server.pagePath).")
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.dim)
      }

      Spacer(minLength: Space.md)

      Button {
        if let url = frameDashboardURL(app) {
          Clipboard.copy(url.absoluteString)
          copiedLink = true
          Task {
            try? await Task.sleep(for: .seconds(2))
            copiedLink = false
          }
        }
      } label: {
        Label(copiedLink ? "Copied" : "Copy link", systemImage: copiedLink ? "checkmark" : "doc.on.doc")
      }
      .buttonStyle(BoardButtonStyle())
      .disabled(frameDashboardURL(app) == nil)
    }
    .padding(.vertical, Space.xxs)
  }

  private func voiceRow(_ satellite: FrameVoiceSatellite) -> some View {
    HStack(spacing: Space.md) {
      Image(systemName: "mic")
        .font(.system(size: 16))
        .foregroundStyle(Palette.muted)
        .frame(width: 28)

      VStack(alignment: .leading, spacing: 3) {
        Text(satellite.name).font(.system(size: 14.5, weight: .medium)).foregroundStyle(Palette.text)
        Text("When it listens, the frame shows Visor. Its ring follows your theme.")
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.dim)
      }

      Spacer(minLength: Space.md)

      HStack(spacing: Space.xs) {
        Image("Brand-HomeAssistant").resizable().scaledToFit().frame(width: 14, height: 14)
        Text("Home Assistant").font(.system(size: 12.5)).foregroundStyle(Palette.muted)
      }
    }
    .padding(.vertical, Space.xxs)
  }
}

private struct PairedFrameRow: View {
  @Environment(AppModel.self) private var app
  let device: FrameDevice
  let layout: FrameLayout
  let model: FrameSettingsModel
  let onRevoke: () -> Void
  @State private var renaming = false
  @State private var draftName = ""

  var body: some View {
    HStack(spacing: Space.md) {
      Image(systemName: "display")
        .font(.system(size: 16))
        .foregroundStyle(Palette.muted)
        .frame(width: 28)

      VStack(alignment: .leading, spacing: 3) {
        HStack(spacing: Space.xs) {
          Text(device.name).font(.system(size: 14.5, weight: .medium)).foregroundStyle(Palette.text)

          Button("Rename \(device.name)", systemImage: "pencil") {
            draftName = device.name
            renaming = true
          }
          .labelStyle(.iconOnly)
          .buttonStyle(HoverRowStyle(radius: 6))
          .foregroundStyle(Palette.dim)
          .hint("Rename")
          .anchoredPopover(isPresented: $renaming, arrowEdge: .bottom) {
            renamePopover
          }
        }

        HStack(spacing: 6) {
          Circle()
            .fill(device.online ? Palette.green : Palette.dim.opacity(0.5))
            .frame(width: 7, height: 7)
          Text(statusText).font(.system(size: 12.5)).foregroundStyle(Palette.dim)
        }

        if !detailsText.isEmpty {
          Text(detailsText).font(.mono(11.5)).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.tail)
        }
      }

      Spacer(minLength: Space.md)

      Menu {
        Button("Rename…") {
          draftName = device.name
          renaming = true
        }
        Button("Revoke…", role: .destructive, action: onRevoke)
      } label: {
        Image(systemName: "ellipsis")
          .font(.system(size: 14))
          .foregroundStyle(Palette.muted)
          .frame(width: 28, height: 28)
      }
      .menuStyle(.borderlessButton)
      .menuIndicator(.hidden)
      .accessibilityLabel("More for \(device.name)")
    }
    .padding(.vertical, Space.xxs)
  }

  private var renamePopover: some View {
    PopoverPanel(width: 280) {
      VStack(alignment: .leading, spacing: Space.sm) {
        PopoverHeading("Rename frame")

        TextField("Frame name", text: $draftName)
          .labelsHidden()
          .boardField()
          .onSubmit { saveRename() }

        HStack {
          Spacer()
          Button("Cancel") { renaming = false }.buttonStyle(BoardButtonStyle())
          Button("Save") { saveRename() }
            .buttonStyle(BoardButtonStyle(prominent: true))
            .disabled(draftName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
      }
      .padding(Space.xs)
    }
  }

  private func saveRename() {
    let trimmed = String(
      draftName.trimmingCharacters(in: .whitespacesAndNewlines).prefix(FrameRules.server.limits.deviceName))
    renaming = false
    guard !trimmed.isEmpty, trimmed != device.name else { return }

    Task { _ = await model.rename(device, to: trimmed, app) }
  }

  private var statusText: String {
    if device.online {
      return "Online, showing \(FrameFormatting.showingText(layout, device.showing))"
    }

    if let seenAt = device.seenAt, let date = ISO8601DateFormatter().date(from: seenAt) {
      return "Offline, last seen \(date.formatted(date: .abbreviated, time: .shortened))"
    }

    return "Offline"
  }

  private var detailsText: String {
    var parts: [String] = []
    if let model = device.model, !model.isEmpty { parts.append(model) }
    if let app = device.app, !app.isEmpty { parts.append("app \(app)") }
    if let trust = device.trustLabel { parts.append(trust) }
    if let paired = formatShortDay(device.pairedAt) { parts.append("paired \(paired)") }

    return parts.joined(separator: " · ")
  }
}

func frameDashboardURL(_ app: AppModel) -> URL? {
  guard let origin = app.homeClient?.server.origin else { return nil }

  return URL(string: FrameRules.server.pagePath, relativeTo: origin)?.absoluteURL
}

func formatShortDay(_ iso: String) -> String? {
  let formatter = ISO8601DateFormatter()
  formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  let date = formatter.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)

  return date?.formatted(.dateTime.month(.abbreviated).day())
}
