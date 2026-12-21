import SwiftUI
import VisorKit

struct FrameBrightnessSection: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let view: FrameSettingsView
  @State private var dayLevel: Double = Double(FrameRules.server.brightness.day.start)
  @State private var nightLevel: Double = 5
  @State private var lastDay: Int = FrameRules.server.brightness.day.start

  var body: some View {
    let range = FrameRules.server.brightness
    let own = view.brightness.day == nil

    Section {
      Toggle(isOn: ownByDay) {
        Text("The frame's own by day")
        Text("Let the frame keep its own system brightness during the day.")
      }

      LabeledContent("By day") {
        HStack(spacing: Space.md) {
          Slider(
            value: $dayLevel,
            in: Double(range.day.min)...Double(range.day.max),
            step: 1
          ) { editing in
            if !editing {
              let value = Int(dayLevel.rounded())
              lastDay = value
              guard value != view.brightness.day else { return }

              Task {
                await model.change(
                  FrameSettingsUpdate(brightness: FrameBrightness(day: value, night: view.brightness.night)),
                  done: "By day the frame is at \(value)%.", app)
              }
            }
          }
          .frame(width: 220)
          .disabled(own)

          Text(own ? "Auto" : "\(Int(dayLevel.rounded()))%")
            .font(.mono(12.5))
            .foregroundStyle(Palette.muted)
            .frame(width: 44, alignment: .trailing)
        }
      }

      LabeledContent("At night") {
        HStack(spacing: Space.md) {
          Slider(
            value: $nightLevel,
            in: Double(range.night.min)...Double(range.night.max),
            step: 1
          ) { editing in
            if !editing {
              let value = Int(nightLevel.rounded())
              guard value != view.brightness.night else { return }

              Task {
                await model.change(
                  FrameSettingsUpdate(brightness: FrameBrightness(day: view.brightness.day, night: value)),
                  done: "At night the frame is at \(value)%.", app)
              }
            }
          }
          .frame(width: 220)

          Text("\(Int(nightLevel.rounded()))%")
            .font(.mono(12.5))
            .foregroundStyle(Palette.muted)
            .frame(width: 44, alignment: .trailing)
        }
      }
    } header: {
      HStack(spacing: Space.xs) {
        Image(systemName: "sun.max").font(.system(size: 15)).foregroundStyle(Palette.muted)
        Text("Brightness")
      }
    }
    .onAppear { sync(view.brightness) }
    .onChange(of: view.brightness) { _, next in sync(next) }
  }

  private var ownByDay: Binding<Bool> {
    Binding(
      get: { view.brightness.day == nil },
      set: { own in
        Task {
          if own {
            await model.change(
              FrameSettingsUpdate(brightness: FrameBrightness(day: nil, night: view.brightness.night)),
              done: "By day the frame keeps its own brightness.", app)
          } else {
            await model.change(
              FrameSettingsUpdate(brightness: FrameBrightness(day: lastDay, night: view.brightness.night)),
              done: "By day the frame is at \(lastDay)%.", app)
          }
        }
      }
    )
  }

  private func sync(_ brightness: FrameBrightness) {
    if let day = brightness.day {
      lastDay = day
      dayLevel = Double(day)
    } else {
      dayLevel = Double(lastDay)
    }

    nightLevel = Double(brightness.night)
  }
}

struct FramePhotosSection: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let view: FrameSettingsView

  private static let recentKey = "__recent__"
  private static let noneKey = "__none__"

  var body: some View {
    Section {
      if !view.immich.configured {
        HStack(spacing: Space.sm) {
          Image("Brand-Immich").resizable().scaledToFit().frame(width: 18, height: 18)
          Text("Connect Immich under Bot, Connectors to show your photos while the frame is idle.")
            .font(.system(size: 13))
            .foregroundStyle(Palette.muted)
        }
      } else {
        LabeledContent {
          HStack(spacing: Space.sm) {
            Picker("Show photos from", selection: sourceKey) {
              Text(FrameRules.server.recentPhotos.name).tag(Self.recentKey)
              ForEach(model.albums) { album in
                Text(album.name).tag(album.id)
              }
              if let missing = missingAlbumId {
                Text("Saved album").tag(missing)
              }
              Divider()
              Text("No photos").tag(Self.noneKey)
            }
            .labelsHidden()
            .frame(width: 220)

            if let note = sourceNote {
              Text(note).font(.system(size: 12.5)).foregroundStyle(Palette.dim)
            }
          }
        } label: {
          Text("Show photos from")
          Text("From Immich")
        }
      }

      if let albumsProblem = model.albumsProblem {
        Text(albumsProblem).font(.system(size: 12.5)).foregroundStyle(Palette.red)
      }

      if view.immich.searchRefused == true {
        Label("To show photos, give Visor's Immich key asset.read.", systemImage: "info.circle")
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.yellow)
      }

      LabeledContent("Order") {
        DeskSegments(
          label: "Order",
          selection: photoOrder,
          choices: FrameRules.server.photoOrders.map { ($0.id, $0.label) }
        )
      }

      LabeledContent("Each photo") {
        NumberStepper(
          value: photoSeconds,
          range: FrameRules.server.photoSeconds.min...FrameRules.server.photoSeconds.max,
          unit: "s")
      }

      LabeledContent {
        DeskSegments(
          label: "Fit",
          selection: photoFit,
          choices: FrameRules.server.photoFits.map { ($0, $0 == "fill" ? "Fill the screen" : "Whole photo") }
        )
      } label: {
        Text("Fit")
        Text(
          view.layout.photoFit == "fill"
            ? "Crops around faces Immich found, or keeps the top."
            : "Shows all of it, on the theme's background."
        )
      }

      if view.immich.facesRefused == true {
        Label("To crop around faces, give Visor's Immich key face.read.", systemImage: "info.circle")
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.yellow)
      }
    } header: {
      HStack(spacing: Space.xs) {
        Image(systemName: "photo").font(.system(size: 15)).foregroundStyle(Palette.muted)
        Text("Photos")
      }
    }
  }

  private var currentSourceKey: String {
    switch view.immich.source {
    case nil: Self.noneKey
    case .recent: Self.recentKey
    case .album(let id): id
    }
  }

  private var missingAlbumId: String? {
    guard case .album(let id) = view.immich.source, !model.albums.contains(where: { $0.id == id }) else {
      return nil
    }

    return id
  }

  private var sourceNote: String? {
    switch view.immich.source {
    case .recent: "Your last \(FrameRules.server.recentPhotos.count)"
    case .album(let id): model.albums.first { $0.id == id }.map { "\($0.count) photos" }
    case nil: nil
    }
  }

  private var sourceKey: Binding<String> {
    Binding(
      get: { currentSourceKey },
      set: { key in
        guard key != currentSourceKey else { return }

        let update: FramePhotoSourceUpdate
        let done: String

        switch key {
        case Self.noneKey:
          update = .clear
          done = "The frame shows no photos."
        case Self.recentKey:
          update = .set(.recent)
          done = "The frame shows \(FrameRules.server.recentPhotos.name)."
        default:
          let name = model.albums.first { $0.id == key }?.name ?? "the album"
          update = .set(.album(id: key))
          done = "The frame shows \(name)."
        }

        Task { await model.change(FrameSettingsUpdate(source: update), done: done, app) }
      }
    )
  }

  private var photoOrder: Binding<String> {
    Binding(
      get: { view.photoOrder },
      set: { next in
        guard next != view.photoOrder else { return }

        let label = FrameRules.server.photoOrders.first { $0.id == next }?.label.lowercased() ?? next
        Task { await model.change(FrameSettingsUpdate(photoOrder: next), done: "Photos show \(label).", app) }
      }
    )
  }

  private var photoSeconds: Binding<Int> {
    Binding(
      get: { view.photoSeconds },
      set: { next in
        let clamped = min(max(next, FrameRules.server.photoSeconds.min), FrameRules.server.photoSeconds.max)
        guard clamped != view.photoSeconds else { return }

        Task {
          await model.change(
            FrameSettingsUpdate(photoSeconds: clamped), done: "Each photo shows for \(clamped) s.", app)
        }
      }
    )
  }

  private var photoFit: Binding<String> {
    Binding(
      get: { view.layout.photoFit },
      set: { next in
        guard next != view.layout.photoFit else { return }

        var layout = view.layout
        layout.photoFit = next
        let done = next == "fill" ? "Photos fill the screen." : "Photos show whole."
        Task { await model.change(FrameSettingsUpdate(layout: layout), done: done, app) }
      }
    )
  }
}

struct FrameScreensSection: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let view: FrameSettingsView

  var body: some View {
    let layout = view.layout

    Section {
      VStack(alignment: .leading, spacing: Space.md) {
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: Space.sm) {
            screenTile(title: "Photos, idle", icon: "photo", cards: layout.idle.count)

            ForEach(Array(layout.tabs.enumerated()), id: \.element.id) { index, tab in
              screenTile(
                title: "\(index + 1) · \(tab.title)",
                icon: "rectangle.grid.2x2",
                cards: tab.pages.first?.cards.count ?? 0)
            }

            screenTile(title: "Night", icon: "moon", cards: 0)

            Button {
              Task {
                await model.change(
                  FrameSettingsUpdate(layout: layout.addingTab()), done: "Added a tab.", app)
              }
            } label: {
              VStack(spacing: Space.xs) {
                RoundedRectangle(cornerRadius: 10)
                  .strokeBorder(style: StrokeStyle(lineWidth: 1, dash: [4, 4]))
                  .foregroundStyle(Palette.dim)
                  .frame(width: 112, height: 70)
                  .overlay {
                    Image(systemName: "plus").font(.system(size: 18)).foregroundStyle(Palette.muted)
                  }
                Text("Add a tab").font(.system(size: 12)).foregroundStyle(Palette.muted)
              }
            }
            .buttonStyle(.plain)
            .disabled(layout.tabs.count >= FrameRules.server.limits.tabs)
          }
        }

        Text(
          "Tap the photos for \(layout.tabs.first?.title ?? "the first tab") and swipe between tabs. \(FrameFormatting.idleSentence(layout.idleAfter))"
        )
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.dim)
      }
      .padding(.vertical, Space.xs)

      LabeledContent("Size") {
        DeskSegments(
          label: "Size",
          selection: scale,
          choices: FrameRules.server.scales.map { ($0, $0.capitalized) }
        )
      }

      LabeledContent("Back to photos after") {
        Picker("Back to photos after", selection: idleAfter) {
          ForEach(FrameRules.server.idleAfter.choices, id: \.self) { seconds in
            Text(FrameFormatting.idleLabel(seconds)).tag(seconds)
          }
        }
        .labelsHidden()
        .frame(width: 140)
      }

      if let editorURL = screensEditorURL {
        SettingsAction(
          title: "Edit screens",
          detail: "Arrange tabs, pages and cards on the 16-by-10 grid in Visor's web editor."
        ) {
          Button("Open Screens Editor", systemImage: "rectangle.grid.2x2") {
            Task { await SystemLinks.open(editorURL) }
          }
        }
      }
    } header: {
      HStack(spacing: Space.xs) {
        Image(systemName: "rectangle.grid.2x2").font(.system(size: 15)).foregroundStyle(Palette.muted)
        Text("Screens")
      }
    }
  }

  private func screenTile(title: String, icon: String, cards: Int) -> some View {
    VStack(spacing: Space.xs) {
      RoundedRectangle(cornerRadius: 10)
        .fill(Palette.bg.opacity(0.6))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(CardLook.hairline))
        .frame(width: 112, height: 70)
        .overlay {
          VStack(spacing: 4) {
            Image(systemName: icon).font(.system(size: 16)).foregroundStyle(Palette.muted)
            if cards > 0 {
              Text("\(cards) \(cards == 1 ? "card" : "cards")")
                .font(.system(size: 11))
                .foregroundStyle(Palette.dim)
            }
          }
        }

      Text(title).font(.system(size: 12)).foregroundStyle(Palette.muted).lineLimit(1)
    }
    .frame(width: 112)
  }

  private var screensEditorURL: URL? {
    guard let origin = app.homeClient?.server.origin else { return nil }

    return URL(string: "/settings/frame/screens", relativeTo: origin)?.absoluteURL
  }

  private var scale: Binding<String> {
    Binding(
      get: { view.layout.scale },
      set: { next in
        guard next != view.layout.scale else { return }

        var layout = view.layout
        layout.scale = next
        let label = next == "standard" ? "standard size" : next
        Task {
          await model.change(
            FrameSettingsUpdate(layout: layout), done: "Everything on the frame is \(label).", app)
        }
      }
    )
  }

  private var idleAfter: Binding<Int> {
    Binding(
      get: { view.layout.idleAfter ?? FrameRules.server.idleAfter.default },
      set: { next in
        let current = view.layout.idleAfter ?? FrameRules.server.idleAfter.default
        guard next != current else { return }

        var layout = view.layout
        layout.idleAfter = next
        let done =
          next == 0
          ? "The frame stays on the dashboard."
          : "The frame goes back to photos after \(FrameFormatting.idleLabel(next))."
        Task { await model.change(FrameSettingsUpdate(layout: layout), done: done, app) }
      }
    )
  }
}
