import AppKit
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers
import VisorKit

extension NSImage {
  convenience init(cgImage: CGImage) {
    self.init(cgImage: cgImage, size: .zero)
  }
}

struct AttachmentPickers: ViewModifier {
  @Environment(AppModel.self) private var app
  @Binding var attaching: Bool
  let videos: Bool
  let took: (TakenMedia) -> Void
  let picked: ([PhotosPickerItem], AppModel) async -> Void
  var files: (([URL], AppModel) async -> Void)?
  var link: (() -> Void)?
  var directory: (name: String?, pick: () -> Void)?
  var shell: (() -> Void)?
  var dismissed: () -> Void = {}
  @State private var picking: [PhotosPickerItem] = []
  @State private var choosingPhotos = false
  @State private var choosingFiles = false
  @State private var armed = false
  @State private var intake = ComposerIntake()

  func body(content: Content) -> some View {
    intake.accepts = accepts
    intake.take = take
    intake.takeFiles = take

    return
      content
      .environment(\.composerIntake, intake)
      .attachMenuPopover(isPresented: $attaching) { menu }
      .onChange(of: attaching) { if attaching { armed = true } }
      .background { if armed { pickers } }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI sets up photosPicker and fileImporter wherever they sit in the tree, shown or not
  /// Joins the composer when the Attach menu first opens, so the composers on screen at launch don't set up pickers
  /// nobody has asked for yet.
  private var pickers: some View {
    Color.clear
      .photosPicker(
        isPresented: $choosingPhotos, selection: $picking, maxSelectionCount: AttachmentLimits.server.images,
        matching: videos ? .any(of: [.images, .videos]) : .images
      )
      .onChange(of: choosingPhotos) { _, open in
        if !open { dismissed() }
      }
      .onChange(of: picking) { _, items in
        guard !items.isEmpty else { return }

        picking = []

        Task { await picked(items, app) }
      }
      .fileImporter(isPresented: $choosingFiles, allowedContentTypes: types, allowsMultipleSelection: true) { result in
        switch result {
        case .success(let urls): take(urls)
        case .failure(let error): app.failure = "Couldn't open the file. \(error.localizedDescription)"
        }

        dismissed()
      }
  }

  fileprivate static let anchor = PopoverAttachmentAnchor.rect(.rect(CGRect(x: 30, y: -Space.xs, width: 1, height: 1)))

  private var menu: some View {
    PopoverPanel {
      PopoverHeading("Attach")
      option(videos ? "Photo or video" : "Photo", "photo.on.rectangle") { choosingPhotos = true }
      option(files == nil ? "Picture file" : "File", "doc") { choosingFiles = true }
      option("Screenshot", "camera.viewfinder") { ComposerScreenshot.capture(into: intake, app: app) }

      if let link { option("Link", "link", link) }

      if let shell { option("Shell mode", "terminal", shell) }

      if let directory {
        option(directory.name.map { "Directory: \($0)" } ?? "Directory", "folder", directory.pick)
      }
    }
  }

  private func option(_ title: String, _ symbol: String, _ action: @escaping () -> Void) -> some View {
    PopoverRow(title) {
      attaching = false
      // oxlint-disable-next-line visor/comments -- AppKit can't present a sheet or panel over an open popover
      // The popover goes first, since a sheet or panel can't open over it.
      Task { action() }
    } lead: {
      Image(systemName: symbol).foregroundStyle(Palette.muted)
    }
  }

  private var types: [UTType] {
    if files != nil { return [.item] }

    return videos ? [.image, .movie] : [.image]
  }

  private func accepts(_ board: NSPasteboard) -> Bool {
    board.canReadObject(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true])
      || board.canReadObject(forClasses: [NSImage.self])
  }

  private func take(_ board: NSPasteboard) {
    let urls = board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []

    if !urls.isEmpty { return take(urls) }

    guard let data = NSImage(pasteboard: board)?.tiffRepresentation, let image = ImageAttachment.shrunk(data) else {
      app.failure = "Couldn't read the picture."

      return
    }

    took(.photo(image))
  }

  private func take(_ urls: [URL]) {
    let limit = AttachmentLimits.server.images
    var rest: [URL] = []
    var pictures = 0

    for url in urls {
      let type = UTType(filenameExtension: url.pathExtension)

      if type?.conforms(to: .image) == true {
        pictures += 1

        if pictures > limit {
          app.failure = "Attach up to \(limit) pictures at once."
        } else if let image = picture(url) {
          took(.photo(image))
        }
      } else if videos, type?.conforms(to: .movie) == true {
        keep(url).map { took(.video($0)) }
      } else if files != nil {
        rest.append(url)
      } else {
        app.failure = "\(url.lastPathComponent) isn't a picture."
      }
    }

    if !rest.isEmpty { Task { await files?(rest, app) } }
  }

  private func picture(_ url: URL) -> ImageAttachment? {
    let access = url.startAccessingSecurityScopedResource()

    defer { if access { url.stopAccessingSecurityScopedResource() } }

    guard let data = try? Data(contentsOf: url), let image = ImageAttachment.shrunk(data) else {
      app.failure = "Couldn't read \(url.lastPathComponent)."

      return nil
    }

    return image
  }

  private func keep(_ url: URL) -> URL? {
    let access = url.startAccessingSecurityScopedResource()

    defer { if access { url.stopAccessingSecurityScopedResource() } }

    do {
      return try PickedMovie.keep(url).url
    } catch {
      app.failure = "Couldn't keep the video. \(error.localizedDescription)"

      return nil
    }
  }
}

extension View {
  func attachMenuPopover<Content: View>(
    isPresented: Binding<Bool>, @ViewBuilder content: @escaping () -> Content
  ) -> some View {
    anchoredPopover(
      isPresented: isPresented, attachmentAnchor: AttachmentPickers.anchor, arrowEdge: .top, content: content
    )
    .holdsComposer(isPresented.wrappedValue)
  }
}
