import SwiftUI
import VisorKit

struct FrameWallNow: View {
  let view: FrameSettingsView
  let model: FrameSettingsModel

  var body: some View {
    let online = view.devices.first(where: \.online)
    let asked = online?.showing ?? FrameEditor.idleScreen
    let screen =
      asked == FrameEditor.nightScreen || view.layout.tabs.contains(where: { $0.id == asked })
      ? asked
      : FrameEditor.idleScreen
    let idle = screen == FrameEditor.idleScreen
    let tab = view.layout.tabs.first { $0.id == screen }
    let chips: [FrameRoomChip] =
      if let tab, tab.areaChips {
        FrameEditor.tabAreas(FrameEditor.tabCards(tab), catalog: model.catalog, icons: view.layout.areaIcons)
      } else {
        []
      }
    let photo = idle ? firstPhotoImage : nil

    VStack(alignment: .leading, spacing: 10) {
      FrameStageView(
        photo: photo,
        panelOpacity: idle && photo != nil ? view.layout.panelOpacity : nil,
        panelBlur: idle && photo != nil ? view.layout.panelBlur : nil,
        tabs: idle
          ? nil
          : view.layout.tabs.map { FrameStageTab(id: $0.id, title: $0.title, icon: $0.icon, on: $0.id == screen) },
        weather: model.live.weather?.now,
        night: screen == FrameEditor.nightScreen,
        chips: chips
      ) {
        wallCards(screen: screen, tab: tab, hasChips: !chips.isEmpty)
      }
      .aspectRatio(16 / 10, contentMode: .fit)

      HStack(spacing: 8) {
        Circle()
          .fill(online != nil ? Palette.accent : Palette.dim)
          .frame(width: 8, height: 8)

        Text(captionText(screen: screen, online: online != nil))
          .font(.system(size: 13))
          .foregroundStyle(Palette.muted)
      }
    }
  }

  private var firstPhotoImage: NSImage? {
    guard let id = model.live.photos?.photos.first?.id else { return nil }
    return model.photoImages[id]
  }

  private func wallCards(screen: String, tab: FrameScreen?, hasChips: Bool) -> some View {
    let cards = FrameEditor.screenCards(view.layout, screen: screen)
    let offset = tab?.center == true ? FrameEditor.centerOffset(cards, top: 1) : FrameOffset(x: 0, y: 0)
    let originX: CGFloat = hasChips ? 8 : 0
    let originY: CGFloat = hasChips ? 72 : 0
    let cellW: CGFloat = hasChips ? CGFloat(FrameRules.server.chipsCell.width) : CGFloat(FrameRules.server.grid.cell)
    let cellH: CGFloat = hasChips ? CGFloat(FrameRules.server.chipsCell.height) : CGFloat(FrameRules.server.grid.cell)

    return ZStack(alignment: .topLeading) {
      ForEach(cards) { card in
        let entity = model.catalog?.entities.first { $0.id == card.entity }
        let name =
          card.title
          ?? FrameEditor.cardName(card, catalog: model.catalog, systems: model.live.servers?.systems ?? [])

        FrameCardFaceView(card: card, name: name, option: entity, live: model.live, chips: hasChips)
          .padding(8)
          .frame(width: CGFloat(card.w) * cellW, height: CGFloat(card.h) * cellH)
          .offset(x: originX + (CGFloat(card.x) + offset.x) * cellW, y: originY + (CGFloat(card.y) + offset.y) * cellH)
      }
    }
  }

  private func captionText(screen: String, online: Bool) -> String {
    let first = view.layout.tabs.first?.title ?? "the first tab"

    if !online { return "No frame is online. Idle, it shows photos; a tap shows \(first)." }
    if screen == FrameEditor.idleScreen { return "On the wall now: photos. A tap shows \(first)." }
    if screen == FrameEditor.nightScreen { return "On the wall now: the night clock." }

    let idle = view.layout.idleAfter ?? FrameRules.server.idleAfter.default
    let shown = FrameFormatting.showingText(view.layout, screen)

    return idle > 0
      ? "On the wall now: \(shown). After \(FrameFormatting.idleLabel(idle)) without a touch, photos."
      : "On the wall now: \(shown). It stays until the photos button."
  }
}

struct FrameWhereItShows: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let view: FrameSettingsView
  @State private var revoking: FrameDevice?
  @State private var revokeProblem: String?
  @State private var copiedLink = false

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      Text("Where it shows")
        .font(.system(size: 15.5, weight: .semibold))
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)

      VStack(alignment: .leading, spacing: 12) {
        ForEach(view.devices) { device in
          PairedFrameRow(device: device, layout: view.layout, model: model) {
            revokeProblem = nil
            revoking = device
          }
        }

        browserRow

        ForEach(view.voice) { satellite in
          voiceRow(satellite)
        }
      }

      if let revokeProblem {
        Text(revokeProblem).font(.system(size: 12.5)).foregroundStyle(Palette.red)
      }
    }
    .confirmationDialog(
      "Revoke \(revoking?.name ?? "")?",
      isPresented: $revoking.shown(),
      titleVisibility: .visible,
      presenting: revoking
    ) { device in
      Button("Revoke", role: .destructive) {
        Task { revokeProblem = await model.revoke(device, app) }
      }
    } message: { _ in
      Text("The frame stops showing Visor at once. Pairing it again needs a new setup code.")
    }
  }

  private var browserRow: some View {
    HStack(spacing: 14) {
      rowIcon("globe")

      VStack(alignment: .leading, spacing: 3) {
        Text("Any signed-in browser")
          .font(.system(size: 15, weight: .medium))
          .foregroundStyle(Palette.text)
        Text("A tablet or a second screen opens the same dashboard at \(FrameRules.server.pagePath).")
          .font(.system(size: 13))
          .foregroundStyle(Palette.dim)
          .fixedSize(horizontal: false, vertical: true)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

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
    .padding(.horizontal, 16)
    .padding(.vertical, 14)
    .windowSurface(Palette.panelDark, in: .rect(cornerRadius: 12))
  }

  private func voiceRow(_ satellite: FrameVoiceSatellite) -> some View {
    HStack(spacing: 14) {
      rowIcon("mic")

      VStack(alignment: .leading, spacing: 3) {
        Text(satellite.name)
          .font(.system(size: 15, weight: .medium))
          .foregroundStyle(Palette.text)
        Text("When it listens, the frame shows Visor. Its ring follows your theme.")
          .font(.system(size: 13))
          .foregroundStyle(Palette.dim)
          .fixedSize(horizontal: false, vertical: true)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      HStack(spacing: 6) {
        Image("Brand-HomeAssistant").resizable().scaledToFit().frame(width: 14, height: 14)
        Text("Home Assistant").font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.muted)
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 14)
    .windowSurface(Palette.panelDark, in: .rect(cornerRadius: 12))
  }

  private func rowIcon(_ symbol: String) -> some View {
    Image(systemName: symbol)
      .font(.system(size: 18))
      .foregroundStyle(Palette.muted)
      .frame(width: 40, height: 40)
      .background(Palette.text.opacity(0.06), in: .rect(cornerRadius: 10))
  }
}

private struct PairedFrameRow: View {
  @Environment(AppModel.self) private var app
  let device: FrameDevice
  let layout: FrameLayout
  let model: FrameSettingsModel
  let onRevoke: () -> Void
  @State private var editing = false
  @State private var draftName = ""
  @State private var savingName = false
  @State private var renameProblem: String?
  @FocusState private var nameFocused: Bool

  var body: some View {
    HStack(spacing: 14) {
      Image(systemName: "display")
        .font(.system(size: 18))
        .foregroundStyle(Palette.muted)
        .frame(width: 40, height: 40)
        .background(Palette.text.opacity(0.06), in: .rect(cornerRadius: 10))

      VStack(alignment: .leading, spacing: 3) {
        nameRow

        if let renameProblem {
          Text(renameProblem).font(.system(size: 12)).foregroundStyle(Palette.red)
        }

        HStack(spacing: 6) {
          Circle()
            .fill(device.online ? Palette.accent : Palette.dim)
            .frame(width: 8, height: 8)
          Text(statusText).font(.system(size: 13)).foregroundStyle(Palette.dim)
        }

        if !detailsText.isEmpty {
          Text(detailsText).font(.mono(11.5)).foregroundStyle(Palette.dim).lineLimit(2)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      Menu {
        Button("Revoke…", role: .destructive, action: onRevoke)
      } label: {
        Image(systemName: "ellipsis")
          .font(.system(size: 15))
          .foregroundStyle(Palette.muted)
          .frame(width: 32, height: 32)
          .contentShape(.rect)
      }
      .menuStyle(.borderlessButton)
      .menuIndicator(.hidden)
      .accessibilityLabel("More for \(device.name)")
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 14)
    .windowSurface(Palette.panelDark, in: .rect(cornerRadius: 12))
  }

  @ViewBuilder
  private var nameRow: some View {
    if editing {
      TextField("Frame name", text: $draftName)
        .labelsHidden()
        .textFieldStyle(.plain)
        .font(.system(size: 15, weight: .medium))
        .padding(.horizontal, 10)
        .frame(height: 32)
        .background(Palette.bg, in: .rect(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.accent))
        .focused($nameFocused)
        .disabled(savingName)
        .onSubmit { saveRename() }
        .onKeyPress(.escape) {
          editing = false
          renameProblem = nil
          return .handled
        }
        .onChange(of: nameFocused) { _, focused in
          if !focused, editing { saveRename() }
        }
        .onAppear { nameFocused = true }
    } else {
      HStack(spacing: 6) {
        Text(device.name)
          .font(.system(size: 15, weight: .medium))
          .foregroundStyle(Palette.text)

        Button("Rename \(device.name)", systemImage: "pencil") {
          renameProblem = nil
          draftName = device.name
          editing = true
        }
        .labelStyle(.iconOnly)
        .font(.system(size: 12))
        .buttonStyle(HoverRowStyle(radius: 6))
        .foregroundStyle(Palette.dim)
        .frame(width: 24, height: 24)
        .hint("Rename")
      }
    }
  }

  private func saveRename() {
    guard !savingName else { return }

    let trimmed = String(
      draftName.trimmingCharacters(in: .whitespacesAndNewlines).prefix(FrameRules.server.limits.deviceName))

    guard !trimmed.isEmpty, trimmed != device.name else {
      editing = false
      return
    }

    savingName = true
    Task {
      let problem = await model.rename(device, to: trimmed, app)
      savingName = false
      if let problem {
        renameProblem = problem
      } else {
        renameProblem = nil
        editing = false
      }
    }
  }

  private var statusText: String {
    if device.online {
      return "Online, showing \(FrameFormatting.showingText(layout, device.showing))"
    }

    if let seenAt = device.seenAt, let date = parseFrameISO(seenAt) {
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

struct FrameBrightnessCard: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let view: FrameSettingsView
  @State private var moving: FrameBrightness?
  @State private var lastDay = FrameRules.server.brightness.day.start

  var body: some View {
    let range = FrameRules.server.brightness
    let current = moving ?? view.brightness
    let own = current.day == nil

    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 12) {
        HStack(spacing: 8) {
          Image(systemName: "sun.max").font(.system(size: 16)).foregroundStyle(Palette.muted)
          Text("Brightness")
            .font(.system(size: 15.5, weight: .semibold))
            .foregroundStyle(Palette.text)
            .accessibilityAddTraits(.isHeader)
        }

        Spacer(minLength: 8)

        HStack(spacing: 10) {
          Toggle("The frame's own by day", isOn: ownByDay(current))
            .toggleStyle(BoardSwitchStyle())
            .labelsHidden()
          Text("The frame's own by day")
            .font(.system(size: 13))
            .foregroundStyle(Palette.dim)
        }
      }

      levelRow(
        label: "By day",
        value: current.day ?? lastDay,
        range: range.day.min...range.day.max,
        disabled: own,
        output: own ? "Auto" : "\(current.day ?? lastDay)%",
        onMove: { day in moving = FrameBrightness(day: day, night: current.night) },
        onCommit: { day in
          lastDay = day
          save(FrameBrightness(day: day, night: current.night), done: "By day the frame is at \(day)%.")
        }
      )

      levelRow(
        label: "At night",
        value: current.night,
        range: range.night.min...range.night.max,
        disabled: false,
        output: "\(current.night)%",
        onMove: { night in moving = FrameBrightness(day: current.day, night: night) },
        onCommit: { night in
          save(FrameBrightness(day: current.day, night: night), done: "At night the frame is at \(night)%.")
        }
      )
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 14)
    .windowSurface(Palette.panelDark, in: .rect(cornerRadius: 12))
    .onAppear {
      if let day = view.brightness.day { lastDay = day }
    }
    .onChange(of: view.brightness.day) { _, next in
      if let next { lastDay = next }
    }
  }

  private func ownByDay(_ current: FrameBrightness) -> Binding<Bool> {
    Binding(
      get: { current.day == nil },
      set: { on in
        if on {
          save(FrameBrightness(day: nil, night: current.night), done: "By day the frame keeps its own brightness.")
        } else {
          save(FrameBrightness(day: lastDay, night: current.night), done: "By day the frame is at \(lastDay)%.")
        }
      }
    )
  }

  private func save(_ next: FrameBrightness, done: String) {
    moving = nil
    guard next != view.brightness else { return }

    model.change(FrameSettingsUpdate(brightness: next), done: done, app)
  }

  private func levelRow(
    label: String,
    value: Int,
    range: ClosedRange<Int>,
    disabled: Bool,
    output: String,
    onMove: @escaping (Int) -> Void,
    onCommit: @escaping (Int) -> Void
  ) -> some View {
    HStack(spacing: 12) {
      Text(label)
        .font(.system(size: 13))
        .foregroundStyle(Palette.dim)
        .frame(width: 72, alignment: .leading)

      FrameCommitSlider(
        label: label,
        value: value,
        range: range,
        disabled: disabled,
        onMove: onMove,
        onCommit: onCommit
      )

      Text(output)
        .font(.mono(13))
        .foregroundStyle(Palette.muted)
        .frame(width: 48, alignment: .trailing)
    }
  }
}

struct FrameCommitSlider: View {
  let label: String
  let value: Int
  let range: ClosedRange<Int>
  var disabled = false
  let onMove: (Int) -> Void
  let onCommit: (Int) -> Void
  @Environment(VimFocus.self) private var vimFocus
  @FocusState private var focused: Bool

  var body: some View {
    let span = max(1, range.upperBound - range.lowerBound)
    let clamped = min(max(value, range.lowerBound), range.upperBound)
    let share = CGFloat(clamped - range.lowerBound) / CGFloat(span)

    GeometryReader { proxy in
      let width = max(20, proxy.size.width)
      let thumb: CGFloat = 16

      ZStack(alignment: .leading) {
        Capsule()
          .fill(Palette.text.opacity(0.14))
          .frame(height: 4)

        Capsule()
          .fill(Palette.accent)
          .frame(width: max(0, width * share), height: 4)

        Circle()
          .fill(Palette.accent)
          .frame(width: thumb, height: thumb)
          .offset(x: (width - thumb) * share)
      }
      .frame(maxHeight: .infinity)
      .contentShape(.rect)
      .gesture(
        DragGesture(minimumDistance: 0)
          .onChanged { drag in
            guard !disabled else { return }
            onMove(valueAt(drag.location.x, width: width))
          }
          .onEnded { drag in
            guard !disabled else { return }
            onCommit(valueAt(drag.location.x, width: width))
          }
      )
    }
    .frame(height: 22)
    .opacity(disabled ? 0.4 : 1)
    .focusable(!disabled)
    .focused($focused)
    .vimFocusRing(focused && vimFocus.showsRing, in: Capsule())
    .onKeyPress(.leftArrow) { step(-1) }
    .onKeyPress(.rightArrow) { step(1) }
    .accessibilityElement()
    .accessibilityLabel(label)
    .accessibilityValue("\(clamped)")
    .accessibilityAdjustableAction { direction in
      _ = step(direction == .increment ? 1 : -1)
    }
  }

  private func valueAt(_ x: CGFloat, width: CGFloat) -> Int {
    let share = min(max(x / max(1, width), 0), 1)
    let span = Double(range.upperBound - range.lowerBound)
    return min(max(range.lowerBound + Int((Double(share) * span).rounded()), range.lowerBound), range.upperBound)
  }

  private func step(_ delta: Int) -> KeyPress.Result {
    guard !disabled else { return .ignored }
    let next = min(max(value + delta, range.lowerBound), range.upperBound)
    onCommit(next)
    return .handled
  }
}

func frameDashboardURL(_ app: AppModel) -> URL? {
  guard let origin = app.homeClient?.server.origin else { return nil }
  return URL(string: FrameRules.server.pagePath, relativeTo: origin)?.absoluteURL
}

func parseFrameISO(_ iso: String) -> Date? {
  let withFraction = ISO8601DateFormatter()
  withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  return withFraction.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
}

func formatShortDay(_ iso: String) -> String? {
  parseFrameISO(iso)?.formatted(.dateTime.month(.abbreviated).day())
}
