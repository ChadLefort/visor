import SwiftUI
import VisorKit

struct FramePhotosCard: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let view: FrameSettingsView

  private static let recentKey = "__recent__"
  private static let noneKey = "__none__"

  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      HStack(spacing: 10) {
        Image(systemName: "photo").font(.system(size: 17)).foregroundStyle(Palette.muted)
        Text("Photos")
          .font(.system(size: 17, weight: .semibold))
          .foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
        Spacer(minLength: 8)
        Text("From Immich").font(.system(size: 13)).foregroundStyle(Palette.dim)
      }

      if !view.immich.configured {
        Text("Connect Immich under Bot, Connectors to show your photos while the frame is idle.")
          .font(.system(size: 13))
          .foregroundStyle(Palette.muted)
          .fixedSize(horizontal: false, vertical: true)
      } else {
        sourceRow
      }

      if let albumsProblem = model.albumsProblem {
        Text(albumsProblem).font(.system(size: 12.5)).foregroundStyle(Palette.red)
      }

      if view.immich.searchRefused == true {
        infoHint("To show photos, give Visor's Immich key asset.read.")
      }

      if let photos = model.live.photos?.photos, !photos.isEmpty {
        photoStrip(photos)
      }

      HStack(alignment: .top, spacing: 20) {
        VStack(alignment: .leading, spacing: 6) {
          Text("Order").font(.system(size: 13)).foregroundStyle(Palette.dim)
          DeskSegments(
            label: "Order",
            selection: photoOrder,
            choices: FrameRules.server.photoOrders.map { ($0.id, $0.label) }
          )
        }

        VStack(alignment: .leading, spacing: 6) {
          Text("Each photo").font(.system(size: 13)).foregroundStyle(Palette.dim)
          FrameSecondsStepper(value: view.photoSeconds) { next in
            guard next != view.photoSeconds else { return }
            model.change(
              FrameSettingsUpdate(photoSeconds: next),
              done: "Each photo shows for \(next) s.",
              app
            )
          }
        }
      }

      fitPicker

      if view.immich.facesRefused == true {
        infoHint("To crop around faces, give Visor's Immich key face.read.")
      }

      Spacer(minLength: 0)
    }
    .padding(.horizontal, 22)
    .padding(.vertical, 20)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .boardCard()
  }

  private var sourceRow: some View {
    HStack(spacing: 12) {
      BoardPicker(title: "Show photos from", selection: sourceKey, choices: sourceChoices)

      if let note = sourceNote {
        Text(note).font(.system(size: 13)).foregroundStyle(Palette.dim)
      }
    }
  }

  private var sourceChoices: [(value: String, name: String)] {
    var items: [(value: String, name: String)] = [(Self.recentKey, FrameRules.server.recentPhotos.name)]
    items.append(contentsOf: model.albums.map { ($0.id, $0.name) })
    if let missing = missingAlbumId { items.append((missing, "Saved album")) }
    items.append((Self.noneKey, "No photos"))
    return items
  }

  private func photoStrip(_ photos: [FramePhotoEntry]) -> some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 6) {
        ForEach(photos.prefix(24)) { photo in
          Group {
            if let image = model.photoImages[photo.id] {
              Image(nsImage: image).resizable().scaledToFill()
            } else {
              Palette.panelDark
            }
          }
          .frame(width: 60, height: 40)
          .clipShape(.rect(cornerRadius: 8))
          .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.borderSubtle))
        }
      }
    }
    .frame(height: 40)
    .accessibilityHidden(true)
  }

  private var fitPicker: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text("Fit").font(.system(size: 13)).foregroundStyle(Palette.dim)

      Grid(horizontalSpacing: 10, verticalSpacing: 10) {
        GridRow {
          fitOption(
            id: "fit",
            name: "Whole photo",
            detail: "Shows all of it, on the theme's background.",
            fill: false
          )
          fitOption(
            id: "fill",
            name: "Fill the screen",
            detail: "Crops around faces Immich found, or keeps the top.",
            fill: true
          )
        }
      }
      .fixedSize(horizontal: false, vertical: true)
    }
  }

  private func fitOption(id: String, name: String, detail: String, fill: Bool) -> some View {
    let selected = view.layout.photoFit == id

    return Button {
      guard !selected else { return }
      var layout = view.layout
      layout.photoFit = id
      let done = id == "fill" ? "Photos fill the screen." : "Photos show whole."
      model.change(FrameSettingsUpdate(layout: layout), done: done, app)
    } label: {
      VStack(alignment: .leading, spacing: 8) {
        fitArt(fill: fill)
        Text(name).font(.system(size: 13.5, weight: .medium)).foregroundStyle(Palette.text)
        Text(detail)
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.dim)
          .fixedSize(horizontal: false, vertical: true)
      }
      .padding(10)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .windowSurface(Palette.panelDark, in: .rect(cornerRadius: 12))
      .overlay(
        RoundedRectangle(cornerRadius: 12)
          .strokeBorder(selected ? Palette.accent : Palette.borderSubtle, lineWidth: selected ? 2 : 1)
      )
      .contentShape(.rect(cornerRadius: 12))
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(selected ? .isSelected : [])
  }

  private func fitArt(fill: Bool) -> some View {
    GeometryReader { proxy in
      let w = proxy.size.width
      let h = proxy.size.height

      ZStack(alignment: .top) {
        (fill ? FrameColors.photoSubject : Palette.bg)

        if !fill {
          Rectangle()
            .fill(FrameColors.photoSubject)
            .frame(width: max(40, w - 92), height: h)
        }

        Circle()
          .fill(FrameColors.photoFace)
          .frame(width: fill ? 26 : 18, height: fill ? 26 : 18)
          .offset(y: fill ? 14 : 18)

        if fill {
          Circle()
            .strokeBorder(Palette.accent, lineWidth: 2)
            .frame(width: 38, height: 38)
            .offset(y: 8)
        }
      }
      .frame(width: w, height: h)
      .clipShape(.rect(cornerRadius: 6))
    }
    .frame(height: 82)
    .accessibilityHidden(true)
  }

  private func infoHint(_ text: String) -> some View {
    HStack(spacing: 8) {
      Image(systemName: "info.circle").font(.system(size: 14))
      Text(text).font(.system(size: 13)).fixedSize(horizontal: false, vertical: true)
    }
    .foregroundStyle(Palette.blue)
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

        model.change(FrameSettingsUpdate(source: update), done: done, app)
      }
    )
  }

  private var photoOrder: Binding<String> {
    Binding(
      get: { view.photoOrder },
      set: { next in
        guard next != view.photoOrder else { return }
        let label = FrameRules.server.photoOrders.first { $0.id == next }?.label.lowercased() ?? next
        model.change(FrameSettingsUpdate(photoOrder: next), done: "Photos show \(label).", app)
      }
    )
  }
}

private struct FrameSecondsStepper: View {
  let value: Int
  let onCommit: (Int) -> Void
  @State private var draft = ""
  @FocusState private var focused: Bool

  private var bounds: FrameRules.PhotoSeconds { FrameRules.server.photoSeconds }

  var body: some View {
    HStack(spacing: 6) {
      Button("Shorter", systemImage: "minus") { step(-5) }
        .labelStyle(.iconOnly)
        .buttonStyle(BoardButtonStyle())
        .frame(width: 32)
        .disabled(value <= bounds.min)

      TextField("Seconds", text: $draft)
        .labelsHidden()
        .textFieldStyle(.plain)
        .multilineTextAlignment(.center)
        .font(.system(size: 13.5))
        .foregroundStyle(Palette.text)
        .frame(width: 64, height: 32)
        .background(Palette.bg, in: .rect(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(focused ? Palette.accent : Palette.border))
        .focused($focused)
        .onSubmit { commitDraft() }
        .onChange(of: focused) { _, isFocused in
          if isFocused {
            draft = "\(value)"
          } else {
            commitDraft()
          }
        }
        .onAppear { draft = "\(value)s" }
        .onChange(of: value) { _, next in
          if !focused { draft = "\(next)s" }
        }

      Button("Longer", systemImage: "plus") { step(5) }
        .labelStyle(.iconOnly)
        .buttonStyle(BoardButtonStyle())
        .frame(width: 32)
        .disabled(value >= bounds.max)
    }
  }

  private func step(_ delta: Int) {
    let next = min(max(value + delta, bounds.min), bounds.max)
    onCommit(next)
  }

  private func commitDraft() {
    let digits = draft.trimmingCharacters(in: CharacterSet.decimalDigits.inverted)
    if let parsed = Int(digits) {
      let clamped = min(max(parsed, bounds.min), bounds.max)
      draft = "\(clamped)s"
      onCommit(clamped)
    } else {
      draft = "\(value)s"
    }
  }
}

struct FrameScreensCard: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let view: FrameSettingsView
  @State private var cardWidth: CGFloat = 560

  var body: some View {
    let layout = view.layout
    let photo = model.live.photos?.photos.first.flatMap { model.photoImages[$0.id] }
    let columnCount = cardWidth < 380 ? 2 : cardWidth >= 760 ? 4 : 3
    let columns = Array(repeating: GridItem(.flexible(), spacing: 12, alignment: .top), count: columnCount)

    VStack(alignment: .leading, spacing: 16) {
      HStack(spacing: 10) {
        Image(systemName: "square.grid.2x2").font(.system(size: 17)).foregroundStyle(Palette.muted)
        Text("Screens")
          .font(.system(size: 17, weight: .semibold))
          .foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
      }

      LazyVGrid(columns: columns, alignment: .leading, spacing: 12) {
        screenButton(screen: FrameEditor.idleScreen, name: "Photos, idle") {
          FrameScreenThumb(cards: layout.idle, header: false, kind: .photos, photo: photo)
        }

        ForEach(Array(layout.tabs.enumerated()), id: \.element.id) { index, tab in
          screenButton(screen: tab.id, name: "\(index + 1) · \(tab.title)") {
            FrameScreenThumb(
              cards: tab.pages.first?.cards ?? [], header: true, kind: .tab, center: tab.center == true)
          }
        }

        screenButton(screen: FrameEditor.nightScreen, name: "Night") {
          FrameScreenThumb(cards: [], header: false, kind: .night)
        }

        addTabTile(layout)
      }

      Text(
        "Tap the photos for \(layout.tabs.first?.title ?? "the first tab") and swipe between tabs. \(FrameFormatting.idleSentence(layout.idleAfter))"
      )
      .font(.system(size: 13))
      .foregroundStyle(Palette.muted)
      .fixedSize(horizontal: false, vertical: true)

      Spacer(minLength: 0)

      VStack(alignment: .leading, spacing: 16) {
        Button {
          model.openScreens()
        } label: {
          Label("Edit screens", systemImage: "square.grid.2x2")
        }
        .buttonStyle(BoardButtonStyle(prominent: true))

        ViewThatFits(in: .horizontal) {
          HStack(spacing: 20) {
            sizeControl
            Spacer(minLength: 12)
            idleControl
          }
          VStack(alignment: .leading, spacing: 12) {
            sizeControl
            idleControl
          }
        }
      }
    }
    .padding(.horizontal, 22)
    .padding(.vertical, 20)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .boardCard()
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      cardWidth = $0
    }
  }

  private func screenButton<Thumb: View>(screen: String, name: String, @ViewBuilder thumb: () -> Thumb) -> some View {
    Button {
      model.openScreens(screen)
    } label: {
      VStack(alignment: .leading, spacing: 6) {
        thumb()
        Text(name)
          .font(.system(size: 13))
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
      }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
  }

  private func addTabTile(_ layout: FrameLayout) -> some View {
    let disabled = layout.tabs.count >= FrameRules.server.limits.tabs

    return Button {
      model.change(FrameSettingsUpdate(layout: FrameEditor.addTab(layout)), done: "Added a tab.", app)
    } label: {
      VStack(alignment: .leading, spacing: 6) {
        RoundedRectangle(cornerRadius: 8)
          .strokeBorder(style: StrokeStyle(lineWidth: 1, dash: [4, 4]))
          .foregroundStyle(Palette.border)
          .aspectRatio(16 / 10, contentMode: .fit)
          .overlay {
            Image(systemName: "plus").font(.system(size: 18)).foregroundStyle(Palette.dim)
          }
        Text("Add a tab").font(.system(size: 13)).foregroundStyle(Palette.muted).lineLimit(1)
      }
      .opacity(disabled ? 0.5 : 1)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .disabled(disabled)
  }

  private var sizeControl: some View {
    HStack(spacing: 12) {
      Text("Size").font(.system(size: 13)).foregroundStyle(Palette.dim)
      DeskSegments(
        label: "Size",
        selection: scale,
        choices: FrameRules.server.scaleChoices.map { ($0.id, $0.label) }
      )
    }
  }

  private var idleControl: some View {
    HStack(spacing: 12) {
      Text("Back to photos after").font(.system(size: 13)).foregroundStyle(Palette.dim)
      BoardPicker(
        title: "Back to photos after",
        selection: idleAfter,
        choices: FrameRules.server.idleAfter.choices.map { ($0, FrameFormatting.idleLabel($0)) }
      )
    }
  }

  private var scale: Binding<String> {
    Binding(
      get: { view.layout.scale },
      set: { next in
        guard next != view.layout.scale else { return }
        var layout = view.layout
        layout.scale = next
        let label = next == "standard" ? "standard size" : next
        model.change(FrameSettingsUpdate(layout: layout), done: "Everything on the frame is \(label).", app)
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
        model.change(FrameSettingsUpdate(layout: layout), done: done, app)
      }
    )
  }
}
