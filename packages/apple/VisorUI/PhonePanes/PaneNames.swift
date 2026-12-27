#if os(iOS)
  import CoreGraphics
  import VisorKit

  extension Route {
    var paneNoun: String {
      switch self {
      case .conversation, .linked: "chat"
      case .terminal, .rexTerminal: "terminal"
      case .directory: "folder"
      case .file, .editor: "file"
      case .jiraIssue: "ticket"
      case .pull, .pullFiles: "pull request"
      case .run: "run"
      case .site, .newPage: "web page"
      case .server: "server"
      case .container: "container"
      case .archived: "Archived"
      case .settings: "Settings"
      default: Place(root: self)?.title ?? ""
      }
    }
  }

  extension PhonePane {
    var noun: String {
      if asking == .empty { return "new pane" }

      return route?.paneNoun ?? place.title
    }
  }

  extension PhonePaneStore {
    func name(_ id: PaneID) -> String {
      guard let pane = pane(id) else { return "" }

      let noun = pane.noun
      let named = noun.first?.isUppercase == true

      guard shown.contains(where: { $0 != id && self.pane($0)?.noun == noun }) else {
        return named ? noun : "the \(noun)"
      }

      return "the \(position(id)) \(noun)"
    }

    func position(_ id: PaneID) -> String {
      var layout = layout

      layout.showAll()

      let frames = layout.frames(in: window).panes.filter(\.value.visible)

      guard let frame = frames[id]?.frame else { return "" }

      let others = frames.filter { $0.key != id }.map(\.value.frame)
      let vertical =
        others.contains { $0.minY >= frame.maxY } ? "top" : others.contains { $0.maxY <= frame.minY } ? "bottom" : nil
      let horizontal =
        others.contains { $0.minX >= frame.maxX } ? "left" : others.contains { $0.maxX <= frame.minX } ? "right" : nil

      return [vertical, horizontal].compactMap(\.self).joined(separator: " ")
    }
  }
#endif
