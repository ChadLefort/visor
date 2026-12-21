#if DEBUG
  import AppKit
  import Foundation
  import notify

  struct SidebarLayoutSnapshot {
    struct SplitColumn {
      let className: String
      let frame: CGRect
      let bounds: CGRect
      let collapsed: Bool
      let hidden: Bool
      let hostingFrame: CGRect?
    }

    struct Split {
      let autosaveName: String?
      let frame: CGRect
      let columns: [SplitColumn]
    }

    let sidebarShown: Bool
    let focusing: Bool
    let navigationShown: Double
    let detailsShown: Double
    let windowWidth: CGFloat
    let splits: [Split]
    let slides: [LayerSlideSnapshot]

    var summary: String {
      var lines = [
        "model: sidebarShown=\(sidebarShown) focusing=\(focusing) navShown=\(Int(navigationShown.rounded())) detShown=\(Int(detailsShown.rounded())) winW=\(Int(windowWidth.rounded()))"
      ]

      for (index, split) in splits.enumerated() {
        lines.append(
          "split[\(index)]: autosave=\(split.autosaveName ?? "nil") frame=\(Self.fmt(split.frame))"
        )

        for (colIndex, col) in split.columns.enumerated() {
          let hostText = col.hostingFrame.map { " host=\(Self.fmt($0))" } ?? ""
          lines.append(
            "  col[\(colIndex)]: \(col.className) frame=\(Self.fmt(col.frame)) bounds=\(Self.fmt(col.bounds)) collapsed=\(col.collapsed) hidden=\(col.hidden)\(hostText)"
          )
        }
      }

      for (index, slide) in slides.enumerated() {
        lines.append(
          "slide[\(index)]: frame=\(Self.fmt(slide.frame)) host=\(Self.fmt(slide.hostFrame)) panelW=\(Int(slide.panelWidth.rounded())) modelX=\(Int(slide.modelOffsetX.rounded())) layerX=\(Self.fmtNum(slide.layerOffsetX)) presX=\(Self.fmtNum(slide.presentedOffsetX)) hostOp=\(Self.fmtNum(CGFloat(slide.hostOpacity))) presOp=\(Self.fmtNum(CGFloat(slide.presentedOpacity))) interactive=\(slide.interactive) anims=\(slide.containerAnimations)/\(slide.hostAnimations)"
        )
      }

      return lines.joined(separator: "\n")
    }

    private static func fmt(_ rect: CGRect) -> String {
      "(\(Int(rect.origin.x.rounded())),\(Int(rect.origin.y.rounded())),\(Int(rect.size.width.rounded()))x\(Int(rect.size.height.rounded())))"
    }

    private static func fmtNum(_ value: CGFloat) -> String {
      value.isNaN ? "nan" : String(format: "%.1f", value)
    }

    func sidebarMismatch(expectedShown: Bool) -> String? {
      guard sidebarShown == expectedShown else {
        return "sidebarShown was \(sidebarShown), expected \(expectedShown)"
      }

      guard let mainSplit = splits.first(where: { $0.frame.height >= 400 }), let sidebarCol = mainSplit.columns.first
      else {
        return "main split view not found"
      }

      if let name = mainSplit.autosaveName, name.contains("SidebarNavigationSplitView") {
        return "sidebar split autosaveName stayed set (\(name))"
      }

      if sidebarCol.collapsed || sidebarCol.hidden {
        return "sidebar column was collapsed=\(sidebarCol.collapsed) hidden=\(sidebarCol.hidden)"
      }

      let expectedWidth = expectedShown ? navigationShown : Double(SidebarView.railColumn)
      if abs(Double(sidebarCol.frame.width) - expectedWidth) > 2 {
        let width = Int(sidebarCol.frame.width.rounded())

        return "sidebar column width was \(width), expected \(Int(expectedWidth.rounded()))"
      }

      return nil
    }
  }

  @MainActor
  enum SidebarLayoutProbe {
    private static var token: Int32 = 0
    private static var listening = false
    private static let notificationName = "com.visor.mac.probe-sidebar"

    static func listenIfRequested() {
      guard !listening, let logPath = UserDefaults.standard.string(forKey: "VisorSidebarProbe"), !logPath.isEmpty else {
        return
      }

      listening = true
      notify_register_dispatch(notificationName, &token, .main) { _ in
        MainActor.assumeIsolated {
          guard let window = NSApp.windows.first(where: { $0.isVisible && !($0 is NSPanel) && $0.frame.width >= 600 })
          else { return }

          let stamp = String(format: "%.3f", Date().timeIntervalSince1970)
          let text = "=== PROBE \(stamp) ===\n\(capture(in: window).summary)\n"

          if let data = text.data(using: .utf8) {
            let url = URL(fileURLWithPath: logPath)
            if FileManager.default.fileExists(atPath: logPath), let handle = try? FileHandle(forWritingTo: url) {
              _ = try? handle.seekToEnd()
              try? handle.write(contentsOf: data)
              try? handle.close()
            } else {
              try? data.write(to: url)
            }
          }
        }
      }
    }

    static func capture(in window: NSWindow) -> SidebarLayoutSnapshot {
      let root = window.contentView
      let splits = root.map(findSplits) ?? []
      let slides = (root.map(findSlides) ?? []).map(\.slideDebugSnapshot)

      return SidebarLayoutSnapshot(
        sidebarShown: Keyboard.shared.sidebarShown,
        focusing: Keyboard.shared.focusing,
        navigationShown: DrawerWidths.shared.navigationShown,
        detailsShown: DrawerWidths.shared.detailsShown,
        windowWidth: window.frame.width,
        splits: splits.map { split in
          SidebarLayoutSnapshot.Split(
            autosaveName: split.autosaveName,
            frame: split.convert(split.bounds, to: nil),
            columns: split.arrangedSubviews.map { sub in
              let host = findHostingView(under: sub)
              return SidebarLayoutSnapshot.SplitColumn(
                className: NSStringFromClass(type(of: sub)),
                frame: sub.frame,
                bounds: sub.bounds,
                collapsed: split.isSubviewCollapsed(sub),
                hidden: sub.isHidden,
                hostingFrame: host.map { $0.convert($0.bounds, to: nil) }
              )
            }
          )
        },
        slides: slides
      )
    }

    private static func findSplits(under view: NSView) -> [NSSplitView] {
      let own = (view as? NSSplitView).map { [$0] } ?? []
      return own + view.subviews.flatMap(findSplits)
    }

    private static func findSlides(under view: NSView) -> [LayerSlideInspectable] {
      let own = (view as? LayerSlideInspectable).map { [$0] } ?? []
      return own + view.subviews.flatMap(findSlides)
    }

    private static func findHostingView(under view: NSView) -> NSView? {
      if NSStringFromClass(type(of: view)).contains("NSHosting") { return view }
      for child in view.subviews {
        if let found = findHostingView(under: child) { return found }
      }
      return nil
    }
  }
#endif
