import SwiftUI
import VisorKit

extension Project {
  var tint: Color? {
    let tone = ProjectGroups.tone(color)

    return tone == ProjectGroups.tone(nil) ? nil : Palette.named(tone)
  }

  var hasIcon: Bool { (icon ?? "auto") != "auto" || iconVersion != nil }

  var rowBackground: Color { tint.map { Palette.panel.mix(with: $0, by: 0.08) } ?? Palette.panel }
}

extension AppModel {
  func knownProject(at path: String?) -> Project? {
    dashboard?.knownProject(at: path)
  }

  func project(at path: String?) -> Project? {
    guard let path else { return nil }

    return dashboard?.project(at: path) ?? Project(path: path)
  }
}

struct ProjectIcon: View {
  @Environment(AppModel.self) private var app
  let project: Project
  var size: CGFloat = 18
  @State private var favicon: PlatformImage?

  var body: some View {
    let shown = auto ? (cached ?? favicon) : nil

    Group {
      if let shown {
        Image(platform: shown).resizable().scaledToFit()
      } else {
        Image(systemName: ProjectRules.symbol(project.icon ?? "auto") ?? "folder")
          .font(.system(size: size * 0.85, weight: .medium))
      }
    }
    .frame(width: size, height: size)
    .foregroundStyle(Palette.named(ProjectGroups.tone(project.color)))
    .task(id: loadKey) { await load() }
    .accessibilityHidden(true)
  }

  private var auto: Bool { (project.icon ?? "auto") == "auto" }

  private var iconPath: String? {
    guard auto, let version = project.iconVersion else { return nil }

    return VisorClient.projectIconPath(project, version: version)
  }

  private var cached: PlatformImage? {
    guard let iconPath, let client = app.client else { return nil }

    return ServerImages.cached(iconPath, from: client)
  }

  private var loadKey: String {
    "\(app.client?.server.origin.absoluteString ?? "") \(project.path) \(project.icon ?? "auto") \(project.iconVersion ?? "")"
  }

  private func load() async {
    guard let iconPath, let client = app.client else {
      favicon = nil

      return
    }

    if let hit = ServerImages.cached(iconPath, from: client) {
      favicon = hit

      return
    }

    favicon = nil
    favicon = await ServerImages.load(iconPath, from: client)
  }
}
