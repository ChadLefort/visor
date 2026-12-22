import SwiftUI
import VisorKit

struct FrameSettingsPage: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  @Environment(\.settingsHeading) private var heading
  @State private var model = FrameSettingsModel()
  @State private var pairing = false
  @State private var paneWidth: CGFloat = 1200

  var body: some View {
    Group {
      if model.editingScreen != nil {
        FrameScreensEditor(model: model)
          .pageBack { model.closeScreens() }
      } else {
        settingsBody
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .task {
      model.startStream(app)
      await model.load(app)

      while !Task.isCancelled {
        try? await Task.sleep(for: .seconds(10))
        await window.seen()
        guard !Task.isCancelled else { break }

        await model.load(app)
      }
    }
    .onDisappear { model.stopStream() }
    .sheet(isPresented: $pairing) {
      FramePairSheet(model: model, lan: model.view?.lan ?? false)
    }
  }

  private var settingsBody: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
        if let heading { SettingsHeadingView(heading: heading) }

        headerBar

        if model.loading && model.view == nil {
          FrameSettingsSkeleton(wide: paneWidth >= 860)
        } else if let problem = model.problem, model.view == nil {
          errorCard(problem)
        } else if let view = model.view {
          heroRow(view)
          cardsGrid(view)
        }
      }
      .padding(.top, heading == nil ? Space.lg : 0)
      .padding(.bottom, Space.xxxl)
      .pageColumnWidth(1680, side: Space.xxxl)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        paneWidth = $0
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .scrollContentBackground(.hidden)
    .edgeFades()
  }

  private var headerBar: some View {
    HStack(alignment: .center, spacing: Space.md) {
      Spacer(minLength: 0)

      FrameSaveStateBar(model: model)

      if let dashboardURL = frameDashboardURL(app) {
        Button {
          Task { await SystemLinks.open(dashboardURL) }
        } label: {
          Label("Open the dashboard", systemImage: "arrow.up.right.square")
        }
        .buttonStyle(BoardButtonStyle())
      }

      Button("Pair a frame") { pairing = true }
        .buttonStyle(BoardButtonStyle(prominent: true))
    }
  }

  @ViewBuilder
  private func heroRow(_ view: FrameSettingsView) -> some View {
    if paneWidth >= 860 {
      HStack(alignment: .top, spacing: 20) {
        FrameWallNow(view: view, model: model)
          .frame(minWidth: 420, maxWidth: 860)

        VStack(alignment: .leading, spacing: 16) {
          FrameWhereItShows(model: model, view: view)
          FrameBrightnessCard(model: model, view: view)
        }
        .frame(minWidth: 380, maxWidth: .infinity, alignment: .topLeading)
      }
    } else {
      VStack(alignment: .leading, spacing: 20) {
        FrameWallNow(view: view, model: model)
        FrameWhereItShows(model: model, view: view)
        FrameBrightnessCard(model: model, view: view)
      }
    }
  }

  private func cardsGrid(_ view: FrameSettingsView) -> some View {
    VStack(alignment: .leading, spacing: 16) {
      if paneWidth >= 800 {
        Grid(horizontalSpacing: 16, verticalSpacing: 16) {
          GridRow {
            FramePhotosCard(model: model, view: view)
              .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            FrameScreensCard(model: model, view: view)
              .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
          }
        }
      } else {
        FramePhotosCard(model: model, view: view)
        FrameScreensCard(model: model, view: view)
      }

      FrameNightCard(model: model, view: view)
      FrameAppCard(model: model, view: view)
    }
  }

  private func errorCard(_ problem: String) -> some View {
    HStack(spacing: Space.md) {
      Image(systemName: "exclamationmark.triangle.fill")
        .foregroundStyle(Palette.red)

      VStack(alignment: .leading, spacing: 4) {
        Text("Can't read Frame settings")
          .font(.system(size: 14.5, weight: .semibold))
          .foregroundStyle(Palette.text)
        Text(problem)
          .font(.system(size: 13))
          .foregroundStyle(Palette.muted)
      }

      Spacer(minLength: Space.md)

      Button("Try again") { Task { await model.load(app) } }
        .buttonStyle(BoardButtonStyle())
    }
    .padding(Space.lg)
    .boardCard()
  }
}

struct FrameSaveStateBar: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  var compact = false

  var body: some View {
    if let state = model.saveState {
      HStack(spacing: 8) {
        switch state {
        case .saving:
          Text("Saving…")
            .font(.system(size: 13))
            .foregroundStyle(Palette.dim)

        case .saved(let message):
          Image(systemName: "checkmark")
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(Palette.accent)
          Text(message)
            .font(.system(size: 13))
            .foregroundStyle(Palette.dim)
            .lineLimit(1)

          if model.undoUpdate != nil {
            Button("Undo") { model.undo(app) }
              .buttonStyle(.plain)
              .font(.system(size: 12.5, weight: .medium))
              .foregroundStyle(Palette.accent)
              .padding(.leading, 4)
          }

        case .failed(let message):
          Text(message)
            .font(.system(size: 13))
            .foregroundStyle(Palette.red)
            .lineLimit(compact ? 1 : 2)
        }
      }
      .frame(minHeight: 32)
    }
  }
}

private struct FrameSettingsSkeleton: View {
  let wide: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 20) {
      if wide {
        HStack(alignment: .top, spacing: 20) {
          wallGhost.frame(minWidth: 420, maxWidth: 860)
          sideGhost.frame(minWidth: 380, maxWidth: .infinity)
        }
      } else {
        wallGhost
        sideGhost
      }

      HStack(spacing: 16) {
        cardGhost(lines: 4, label: nil)
        cardGhost(lines: 4, label: nil)
      }

      cardGhost(lines: 2, label: nil)
    }
  }

  private var wallGhost: some View {
    RoundedRectangle(cornerRadius: 14)
      .fill(Palette.panel)
      .aspectRatio(16 / 10, contentMode: .fit)
      .ghost(0, label: "Loading Frame settings")
  }

  private var sideGhost: some View {
    VStack(alignment: .leading, spacing: 12) {
      RoundedRectangle(cornerRadius: 12).fill(Palette.panelDark).frame(height: 76).ghost(1)
      RoundedRectangle(cornerRadius: 12).fill(Palette.panelDark).frame(height: 118).ghost(2)
    }
  }

  private func cardGhost(lines: Int, label: String?) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      ForEach(0..<lines, id: \.self) { index in
        Text(GhostSamples.line(index))
          .font(.system(size: 14))
          .lineLimit(1)
          .ghost(index + 3, label: index == 0 ? label : nil)
      }
    }
    .padding(20)
    .frame(maxWidth: .infinity, alignment: .leading)
    .boardCard()
  }
}
