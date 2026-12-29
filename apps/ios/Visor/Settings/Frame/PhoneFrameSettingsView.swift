import SwiftUI
import VisorKit

struct PhoneFrameSettingsView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  @State private var model = FrameSettingsModel()
  @State private var pairing = false
  @State private var renaming: FrameDevice?
  @State private var renameText = ""
  @State private var revoking: FrameDevice?
  @State private var deviceError: String?
  @State private var copiedLink = false

  private var rules: FrameRules { FrameRules.server }

  var body: some View {
    SettingsList {
      if let view = model.view {
        stageSection(view)
        devicesSection(view)
        PhoneFramePreferenceSections(model: model, view: view)
      } else if let problem = model.problem {
        Section("Can't read Frame settings") {
          Text(problem).font(.footnote).foregroundStyle(Palette.muted)
          Button("Try again") { Task { await model.load(app) } }
        }
        .listRowBackground(Palette.panel)
      } else {
        GhostSections(
          label: "Loading Frame settings",
          sections: [
            GhostSection("On the wall now", [.area(200)]),
            GhostSection("Where it shows", [.item, .item]),
            GhostSection("Brightness", [.toggle("Automatic"), .meter]),
          ])
      }
    }
    .pageTitle("Frame")
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        Button("Pair", systemImage: "plus") { pairing = true }
      }
    }
    .task {
      model.startStream(app)
      await model.load(app)
    }
    .onDisappear { model.stopStream() }
    .ringRefreshable { await model.load(app) }
    .pinnedBar(.bottom, inset: false) { saveBanner }
    .sheet(isPresented: $pairing) {
      PhoneFramePairSheet(model: model)
    }
    .alert(
      "Rename \(renaming?.name ?? "frame")",
      isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })
    ) {
      TextField("Name", text: $renameText)
      Button("Cancel", role: .cancel) { renaming = nil }
      Button("Save") {
        if let device = renaming {
          let next = renameText
          renaming = nil
          Task { deviceError = await model.rename(device, to: next, app) }
        }
      }
    }
    .confirmationDialog(
      "Disconnect \(revoking?.name ?? "this frame")?",
      isPresented: Binding(get: { revoking != nil }, set: { if !$0 { revoking = nil } }),
      titleVisibility: .visible, presenting: revoking
    ) { device in
      Button("Revoke access", role: .destructive) {
        Task { deviceError = await model.revoke(device, app) }
      }
    } message: { _ in
      Text("It will need to be paired again to reconnect.")
    }
  }

  private func stageSection(_ view: FrameSettingsView) -> some View {
    let online = view.devices.first(where: \.online)
    let showing = online?.showing
    let photo = model.live.photos?.photos.first.flatMap { model.photoImages[$0.id] }
    let isNight = showing == FrameEditor.nightScreen
    let isIdle = showing == nil || showing == FrameEditor.idleScreen
    let tab = isIdle || isNight ? nil : view.layout.tabs.first { $0.id == showing }
    let cards = tab?.pages.first?.cards ?? view.layout.idle
    let tabs = tab.map { current in
      view.layout.tabs.map { FrameStageTab(id: $0.id, title: $0.title, icon: $0.icon, on: $0.id == current.id) }
    }

    return Section {
      FrameStageView(
        photo: isIdle ? photo : nil,
        panelOpacity: view.layout.panelOpacity,
        panelBlur: view.layout.panelBlur,
        tabs: tabs,
        weather: model.live.weather?.now,
        night: isNight
      ) {
        PhoneFrameCardsCanvas(
          cards: cards,
          center: tab?.center == true,
          idle: isIdle,
          catalog: model.catalog,
          live: model.live
        )
      }
      .aspectRatio(16 / 10, contentMode: .fit)
      .listRowInsets(EdgeInsets(top: 10, leading: 10, bottom: 10, trailing: 10))

      HStack(spacing: 8) {
        Circle().fill(online != nil ? Palette.green : Palette.dim).frame(width: 8, height: 8)
        Text(statusLine(view, online: online))
          .font(.footnote)
          .foregroundStyle(Palette.muted)
      }

      if let dashboard = dashboardURL {
        Button {
          openURL(dashboard)
        } label: {
          Label("Open the dashboard", systemImage: "arrow.up.right.square")
        }
      }

      Button("Pair a frame", systemImage: "qrcode") { pairing = true }
    } header: {
      Text("On the wall now")
    }
    .listRowBackground(Palette.panel)
  }

  private func devicesSection(_ view: FrameSettingsView) -> some View {
    Section {
      if let dashboard = dashboardURL {
        HStack {
          VStack(alignment: .leading, spacing: 2) {
            Text("Any signed-in browser")
            Text("Opens the same dashboard at \(rules.pagePath).")
              .font(.footnote)
              .foregroundStyle(Palette.muted)
          }
          Spacer()
          Button(copiedLink ? "Copied" : "Copy link") {
            Clipboard.copy(dashboard.absoluteString)
            copiedLink = true
          }
          .buttonStyle(.bordered)
        }
      }

      if let deviceError {
        Text(deviceError).font(.footnote).foregroundStyle(Palette.red)
      }

      ForEach(view.devices) { device in
        deviceRow(device, appInfo: view.app, layout: view.layout)
      }
    } header: {
      Text("Where it shows")
    }
    .listRowBackground(Palette.panel)
  }

  private func deviceRow(_ device: FrameDevice, appInfo: FrameApp?, layout: FrameLayout) -> some View {
    let refusal = FrameFormatting.updateRefusal(device: device, app: appInfo)

    return HStack(spacing: 12) {
      Circle().fill(device.online ? Palette.green : Palette.dim).frame(width: 8, height: 8)

      VStack(alignment: .leading, spacing: 2) {
        Text(device.name).foregroundStyle(Palette.text)
        Text(deviceSubtitle(device, layout: layout)).font(.footnote).foregroundStyle(Palette.muted)

        if let problem = model.updateProblems[device.id] {
          Text(problem).font(.footnote).foregroundStyle(Palette.red)
        }
      }

      Spacer()

      Menu {
        Button("Rename", systemImage: "pencil") {
          renameText = device.name
          renaming = device
        }

        if refusal == nil {
          Button("Send app update", systemImage: "arrow.down.circle") {
            Task { await model.sendUpdate(device, reinstall: false, app) }
          }
        }

        Button("Revoke", systemImage: "trash", role: .destructive) {
          revoking = device
        }
      } label: {
        Image(systemName: "ellipsis.circle").font(.title3).foregroundStyle(Palette.muted)
      }
      .disabled(model.updatingDeviceId == device.id)
    }
  }

  @ViewBuilder
  private var saveBanner: some View {
    if let state = model.saveState {
      HStack(spacing: 10) {
        switch state {
        case .saving:
          LoadingRing(size: .small)
          Text("Saving...").font(.footnote).foregroundStyle(Palette.muted)
        case .saved(let message):
          Text(message).font(.footnote).foregroundStyle(Palette.text).lineLimit(2)
          if model.undoUpdate != nil {
            Spacer(minLength: 4)
            Button("Undo") { model.undo(app) }
              .font(.footnote.weight(.semibold))
              .foregroundStyle(Palette.accent)
          }
        case .failed(let message):
          Text(message).font(.footnote).foregroundStyle(Palette.red).lineLimit(2)
        }
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 10)
      .controlGlass(in: .capsule, interactive: false)
      .padding(.horizontal, 16)
      .padding(.bottom, 6)
    }
  }

  private var dashboardURL: URL? {
    app.homeClient?.server.origin.appending(
      path: rules.pagePath.trimmingCharacters(in: CharacterSet(charactersIn: "/")))
  }

  private func statusLine(_ view: FrameSettingsView, online: FrameDevice?) -> String {
    if let online {
      return "\(online.name) is showing \(FrameFormatting.showingText(view.layout, online.showing))."
    }

    let firstTab = view.layout.tabs.first?.title ?? "the dashboard"

    return "No frame is online. Idle, it shows photos; a tap shows \(firstTab)."
  }

  private func deviceSubtitle(_ device: FrameDevice, layout: FrameLayout) -> String {
    let parts = [
      device.online ? "Showing \(FrameFormatting.showingText(layout, device.showing))" : "Offline",
      device.model,
      device.app,
      device.trustLabel,
    ].compactMap { $0 }

    return parts.joined(separator: " · ")
  }
}

private struct PhoneFramePreferenceSections: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let view: FrameSettingsView
  @State private var dayBrightness: Double?
  @State private var nightBrightness: Double?

  private var rules: FrameRules { FrameRules.server }

  var body: some View {
    brightnessSection
    photosSection
    screensSection
    nightSection
    appSection
  }

  private var brightnessSection: some View {
    let autoDay = view.brightness.day == nil
    let dayShown = dayBrightness ?? Double(view.brightness.day ?? rules.brightness.day.start)
    let nightShown = nightBrightness ?? Double(view.brightness.night)

    return Section("Brightness") {
      Toggle(
        "The frame's own by day",
        isOn: Binding(
          get: { autoDay },
          set: { isAuto in
            var next = view.brightness
            next.day = isAuto ? nil : rules.brightness.day.start
            dayBrightness = nil
            model.change(
              FrameSettingsUpdate(brightness: next),
              done: isAuto ? "The frame picks its own day brightness." : "Day brightness set.", app)
          }
        ))

      VStack(alignment: .leading, spacing: 4) {
        HStack {
          Text("By day").foregroundStyle(autoDay ? Palette.dim : Palette.text)
          Spacer()
          Text(autoDay ? "Auto" : "\(Int(dayShown.rounded()))%").font(.mono(13)).foregroundStyle(Palette.muted)
        }

        Slider(
          value: Binding(get: { dayShown }, set: { dayBrightness = $0 }),
          in: Double(rules.brightness.day.min)...Double(rules.brightness.day.max),
          step: 1
        ) { editing in
          if !editing, let value = dayBrightness {
            var next = view.brightness
            next.day = Int(value.rounded())
            dayBrightness = nil
            model.change(FrameSettingsUpdate(brightness: next), done: "Day brightness saved.", app)
          }
        }
        .disabled(autoDay)
      }

      VStack(alignment: .leading, spacing: 4) {
        HStack {
          Text("At night")
          Spacer()
          Text("\(Int(nightShown.rounded()))%").font(.mono(13)).foregroundStyle(Palette.muted)
        }

        Slider(
          value: Binding(get: { nightShown }, set: { nightBrightness = $0 }),
          in: Double(rules.brightness.night.min)...Double(rules.brightness.night.max),
          step: 1
        ) { editing in
          if !editing, let value = nightBrightness {
            var next = view.brightness
            next.night = Int(value.rounded())
            nightBrightness = nil
            model.change(FrameSettingsUpdate(brightness: next), done: "Night brightness saved.", app)
          }
        }
      }
    }
    .listRowBackground(Palette.panel)
  }

  private var photosSection: some View {
    Section("Photos") {
      photoSourceRows

      Stepper(
        value: Binding(
          get: { view.photoSeconds },
          set: { seconds in
            model.change(FrameSettingsUpdate(photoSeconds: seconds), done: "Photo interval saved.", app)
          }
        ),
        in: rules.photoSeconds.min...rules.photoSeconds.max,
        step: 5
      ) {
        HStack {
          Text("Change photo every")
          Spacer()
          Text("\(view.photoSeconds)s").font(.mono(14)).foregroundStyle(Palette.muted)
        }
      }

      Picker(
        "Order",
        selection: Binding(
          get: { view.photoOrder },
          set: { order in model.change(FrameSettingsUpdate(photoOrder: order), done: "Photo order saved.", app) }
        )
      ) {
        ForEach(rules.photoOrders) { choice in
          Text(choice.label).tag(choice.id)
        }
      }

      Picker(
        "Fit",
        selection: Binding(
          get: { view.layout.photoFit },
          set: { fit in
            var layout = view.layout
            layout.photoFit = fit
            model.change(FrameSettingsUpdate(layout: layout), done: "Photo fit saved.", app)
          }
        )
      ) {
        ForEach(rules.photoFits, id: \.self) { fit in
          Text(fit.capitalized).tag(fit)
        }
      }
    }
    .listRowBackground(Palette.panel)
  }

  @ViewBuilder
  private var photoSourceRows: some View {
    if view.immich.configured {
      Picker("Photo source", selection: photoSourceBinding) {
        Text("Off").tag("none")
        Text(rules.recentPhotos.name).tag("recent")

        ForEach(model.albums) { album in
          Text("\(album.name) (\(album.count))").tag("album:\(album.id)")
        }
      }

      if let problem = model.albumsProblem {
        Text(problem).font(.footnote).foregroundStyle(Palette.red)
      }

      let photos = Array((model.live.photos?.photos ?? []).prefix(12))

      if !photos.isEmpty {
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: 8) {
            ForEach(photos) { photo in
              Group {
                if let image = model.photoImages[photo.id] {
                  Image(platform: image).resizable().scaledToFill()
                } else {
                  Rectangle().fill(Palette.panelDark)
                }
              }
              .frame(width: 72, height: 50)
              .clipShape(.rect(cornerRadius: 8))
            }
          }
          .padding(.vertical, 4)
        }
      }
    } else {
      Text("Connect Immich in \(Connector.immich.settingsPlace) on the desktop to show photos on the frame.")
        .font(.footnote)
        .foregroundStyle(Palette.muted)
    }
  }

  private var screensSection: some View {
    Section("Screens") {
      NavigationLink {
        PhoneFrameScreensView(model: model).ignoresOtherPanesKeyboard()
      } label: {
        VStack(alignment: .leading, spacing: 2) {
          Text("Edit screens & cards")
          Text("\(view.layout.tabs.count) tabs · \(view.layout.idle.count) photo cards")
            .font(.footnote)
            .foregroundStyle(Palette.muted)
        }
      }

      Picker(
        "Return to photos after",
        selection: Binding(
          get: { view.layout.idleAfter ?? rules.idleAfter.default },
          set: { seconds in
            var layout = view.layout
            layout.idleAfter = seconds
            model.change(FrameSettingsUpdate(layout: layout), done: "Idle timeout saved.", app)
          }
        )
      ) {
        ForEach(rules.idleAfter.choices, id: \.self) { seconds in
          Text(FrameFormatting.idleLabel(seconds)).tag(seconds)
        }
      }

      Picker(
        "Text & card size",
        selection: Binding(
          get: { view.layout.scale },
          set: { scale in
            var layout = view.layout
            layout.scale = scale
            model.change(FrameSettingsUpdate(layout: layout), done: "Frame scale saved.", app)
          }
        )
      ) {
        ForEach(rules.scaleChoices) { choice in
          Text(choice.label).tag(choice.id)
        }
      }
    }
    .listRowBackground(Palette.panel)
  }

  private var nightSection: some View {
    Section("Night") {
      DatePicker(
        "Starts",
        selection: clockBinding(
          value: view.night.start,
          set: { start in
            var night = view.night
            night.start = start
            model.change(FrameSettingsUpdate(night: night), done: "Night schedule saved.", app)
          }),
        displayedComponents: .hourAndMinute)

      DatePicker(
        "Ends",
        selection: clockBinding(
          value: view.night.end,
          set: { end in
            var night = view.night
            night.end = end
            model.change(FrameSettingsUpdate(night: night), done: "Night schedule saved.", app)
          }),
        displayedComponents: .hourAndMinute)
    }
    .listRowBackground(Palette.panel)
  }

  private var appSection: some View {
    Section("Frame app") {
      if let appInfo = view.app {
        LabeledContent("Version", value: "\(appInfo.versionName) (\(appInfo.versionCode))")
        LabeledContent("Signer", value: appInfo.shortSigner)
      } else {
        Text("No frame APK uploaded yet. Upload an Android APK from Visor on the desktop.")
          .font(.footnote)
          .foregroundStyle(Palette.muted)
      }
    }
    .listRowBackground(Palette.panel)
  }

  private var photoSourceBinding: Binding<String> {
    Binding(
      get: {
        switch view.immich.source {
        case .recent: "recent"
        case .album(let id): "album:\(id)"
        case nil: "none"
        }
      },
      set: { tag in
        let update: FramePhotoSourceUpdate =
          if tag == "recent" {
            .set(.recent)
          } else if tag.hasPrefix("album:") {
            .set(.album(id: String(tag.dropFirst("album:".count))))
          } else {
            .clear
          }

        model.change(FrameSettingsUpdate(source: update), done: "Photo source saved.", app)
      }
    )
  }

  private func clockBinding(value: String, set: @escaping (String) -> Void) -> Binding<Date> {
    Binding(
      get: {
        let total = FrameFormatting.clockMinutes(value)
        var components = Calendar.current.dateComponents([.year, .month, .day], from: .now)
        components.hour = (total / 60) % 24
        components.minute = total % 60

        return Calendar.current.date(from: components) ?? .now
      },
      set: { date in
        let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
        let minutes = (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
        set(FrameFormatting.clockTime(minutes: minutes))
      }
    )
  }
}

struct PhoneFrameCardsCanvas: View {
  let cards: [FrameCard]
  let center: Bool
  let idle: Bool
  let catalog: FrameEntityCatalog?
  let live: FrameLive

  var body: some View {
    let cell = CGFloat(FrameRules.server.grid.cell)
    let offset =
      center ? FrameEditor.centerOffset(cards, top: FrameEditor.firstRow(idle: idle)) : FrameOffset(x: 0, y: 0)

    ZStack(alignment: .topLeading) {
      ForEach(cards) { card in
        let name = FrameEditor.cardName(card, catalog: catalog, systems: live.servers?.systems ?? [])
        let option = card.entity.flatMap { id in catalog?.entities.first { $0.id == id } }

        FrameCardFaceView(card: card, name: name, option: option, live: live)
          .frame(width: CGFloat(card.w) * cell - 16, height: CGFloat(card.h) * cell - 16)
          .offset(x: (CGFloat(card.x) + offset.x) * cell + 8, y: (CGFloat(card.y) + offset.y) * cell + 8)
      }
    }
  }
}
