import SwiftUI
import VisorKit

struct FrameSettingsPage: View {
  @Environment(AppModel.self) private var app
  @State private var model = FrameSettingsModel()
  @State private var pairing = false

  var body: some View {
    SettingsList {
      Section {
        headerBar
      }
      .settingsBare()

      if let banner = model.savedBanner {
        Section {
          HStack(spacing: Space.sm) {
            Label(banner, systemImage: "checkmark.circle.fill")
              .font(.system(size: 13))
              .foregroundStyle(Palette.green)

            Spacer(minLength: Space.md)

            if model.undoUpdate != nil {
              Button("Undo") { Task { await model.undo(app) } }
                .buttonStyle(BoardButtonStyle())
            }
          }
        }
      }

      if model.loading && model.view == nil {
        GhostSections(label: "Loading Frame settings", rows: [2, 3, 2])
      } else if let problem = model.problem, model.view == nil {
        Section("Can't read Frame settings") {
          Text(problem).foregroundStyle(Palette.muted)
          Button("Try again") { Task { await model.load(app) } }
        }
      } else if let view = model.view {
        FrameDevicesSection(model: model, view: view)
        FrameBrightnessSection(model: model, view: view)
        FramePhotosSection(model: model, view: view)
        FrameScreensSection(model: model, view: view)
        FrameNightSection(model: model, view: view)
        FrameAppSection(model: model, view: view)
      }
    }
    .task {
      await model.load(app)

      while !Task.isCancelled {
        try? await Task.sleep(for: .seconds(10))
        guard !Task.isCancelled else { break }

        await model.load(app)
      }
    }
    .sheet(isPresented: $pairing) {
      FramePairSheet(model: model, lan: model.view?.lan ?? false)
    }
  }

  private var headerBar: some View {
    HStack(alignment: .center, spacing: Space.md) {
      Text("Your photos, your day and your home on the wall, and in any browser where you're signed in.")
        .font(.system(size: 13.5))
        .foregroundStyle(Palette.dim)
        .frame(maxWidth: .infinity, alignment: .leading)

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
}
