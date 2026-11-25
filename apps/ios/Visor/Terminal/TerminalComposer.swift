import PhotosUI
import SwiftUI
import TerminalCore
import VisorKit

/// The composer in the bar's place: the phone's own keyboard, with its corrections and dictation, and
/// photos and videos for the agent in the terminal. Send uploads each one to Visor and pastes its path
/// on its own, which an agent CLI like Claude Code turns into the image, then pastes the text and
/// presses Return. `>_` goes back to the terminal's keys.
struct TerminalComposer: View {
  @Environment(AppModel.self) private var app
  let host: TerminalHost
  @State private var text = ""
  @State private var attachments: [TerminalAttachment] = []
  /// Whether the composer is on screen, so a pick that finishes after it's gone throws its copies away.
  @State private var showing = false
  /// The attachments still on their way to Visor while it sends.
  @State private var uploading: Set<UUID> = []
  @State private var attaching = false
  @State private var chosen: AttachmentSheet.Choice?
  @State private var picked: [PhotosPickerItem] = []
  @State private var choosingPhotos = false
  @State private var takingPhoto = false
  @State private var sending = false
  @State private var dictation = Dictation()
  var focused: FocusState<Bool>.Binding

  var body: some View {
    let canSend = !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !attachments.isEmpty

    ComposerCard(
      text: $text, focused: focused, placeholder: "Write to the terminal", mode: .terminal(back: back),
      dictation: dictation, canSend: canSend && !sending, attach: { attaching = true }, tray: tray, send: send
    )
    .padding(.horizontal, 8)
    .padding(.bottom, 4)
    .onAppear {
      showing = true
      focused.wrappedValue = true
    }
    // Leaving the terminal drops picked videos' copies, unless a send is still uploading them.
    .onDisappear {
      showing = false

      if !sending { for attachment in attachments { attachment.discard() } }
    }
    // The picker opens once this sheet has gone, since one sheet can't open over another.
    .sheet(isPresented: $attaching, onDismiss: openChosen) {
      // The agent in a terminal reads photos and videos from their paths, and nothing else.
      AttachmentSheet(choices: [.camera, .photos], videos: true) { choice in
        chosen = choice
        attaching = false
      }
    }
    .fullScreenCover(isPresented: $takingPhoto, onDismiss: refocus) {
      CameraPicker(videos: true) { shot in
        switch shot {
        case .photo(let image):
          if let attachment = ImageAttachments.attachment(image) {
            attachments.append(TerminalAttachment(image: attachment))
          }
        case .video(let url):
          Task {
            guard let attachment = await TerminalAttachment.video(url, app: app) else { return }

            if showing { attachments.append(attachment) } else { attachment.discard() }
          }
        }
      }
      .ignoresSafeArea()
    }
    .photosPicker(
      isPresented: $choosingPhotos, selection: $picked, maxSelectionCount: AttachmentLimits.server.images,
      matching: .any(of: [.images, .videos])
    )
    .onChange(of: choosingPhotos) { _, open in
      if !open { refocus() }
    }
    .onChange(of: picked) { _, items in
      guard !items.isEmpty else { return }

      // Emptied so the picker opens with nothing chosen, and a second pick doesn't bring the first back.
      picked = []

      Task {
        let loaded = await TerminalAttachment.load(items, app: app)

        if showing { attachments += loaded } else { for attachment in loaded { attachment.discard() } }
      }
    }
  }

  private var tray: AttachmentTray? {
    guard !attachments.isEmpty else { return nil }

    return AttachmentTray(
      items: attachments.map { $0.thumb(uploading: uploading.contains($0.id)) },
      remove: { index in attachments.remove(at: index).discard() })
  }

  private func openChosen() {
    switch chosen {
    case .camera: takingPhoto = true
    case .photos: choosingPhotos = true
    case .file, .link, .folder, nil: refocus()
    }

    chosen = nil
  }

  // The composer shows only while its field has focus, which a sheet over it takes away.
  private func refocus() { focused.wrappedValue = true }

  private func back() {
    if dictation.listening { dictation.cancel() }

    for attachment in attachments { attachment.discard() }

    host.keyboard.composing = false
    host.showKeyboard()
  }

  private func send() {
    let message = text.trimmingCharacters(in: .whitespacesAndNewlines)

    if dictation.listening { dictation.toggle(into: $text) }

    sending = true
    uploading = Set(attachments.map(\.id))

    Task {
      defer {
        sending = false
        uploading = []
      }

      var paths: [String] = []

      for (index, attachment) in attachments.enumerated() {
        guard
          let file = await app.attempt(
            "Couldn't upload the \(attachment.noun)", { try await attachment.upload(number: index + 1, with: $0) })
        else { return }

        uploading.remove(attachment.id)
        paths.append(file.path)
      }

      let session = host.session
      let terminal = session.terminal
      var pieces = paths.flatMap { [terminal.paste($0), Array(" ".utf8)] }

      if !message.isEmpty { pieces.append(terminal.paste(message)) }

      pieces.append(terminal.encode(.enter, modifiers: []))

      await session.send(apart: pieces)

      text = ""
      for attachment in attachments { attachment.discard() }

      attachments = []
    }
  }
}

/// A photo or video waiting to go to the terminal.
private struct TerminalAttachment: Identifiable {
  enum Media {
    case image(ImageAttachment)
    /// The copy of the library's file the composer keeps until it's sent or removed.
    case video(URL, duration: Double, frame: UIImage?)
  }

  let id = UUID()
  let media: Media

  init(image: ImageAttachment) {
    media = .image(image)
  }

  private init(video: URL, duration: Double, frame: UIImage?) {
    media = .video(video, duration: duration, frame: frame)
  }

  var noun: String {
    if case .video = media { "video" } else { "photo" }
  }

  func thumb(uploading: Bool) -> AttachmentThumb {
    switch media {
    case .image(let image): AttachmentThumb(id: id.uuidString, picture: .encoded(image), uploading: uploading)
    case .video(_, let duration, let frame):
      AttachmentThumb(id: id.uuidString, picture: frame.map { .decoded($0) }, duration: duration, uploading: uploading)
    }
  }

  func discard() {
    if case .video(let url, _, _) = media { PickedMovie.discard(url) }
  }

  /// What the picker chose, a video over what Visor takes left out with the reason shown.
  static func load(_ items: [PhotosPickerItem], app: AppModel) async -> [TerminalAttachment] {
    var loaded: [TerminalAttachment] = []

    for item in items.prefix(AttachmentLimits.server.images) {
      guard item.supportedContentTypes.contains(where: { $0.conforms(to: .movie) }) else {
        loaded += await ImageAttachments.load([item]).map(TerminalAttachment.init(image:))

        continue
      }

      guard let movie = try? await item.loadTransferable(type: PickedMovie.self) else {
        app.failure = "Couldn't load the video."

        continue
      }

      if let video = await video(movie.url, app: app) { loaded.append(video) }
    }

    return loaded
  }

  /// A video kept on the phone, or none, with the reason shown, when it's over what Visor takes.
  static func video(_ url: URL, app: AppModel) async -> TerminalAttachment? {
    let bytes = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0

    guard bytes <= AttachmentLimits.server.fileBytes else {
      PickedMovie.discard(url)
      app.failure = UploadedFile.tooLarge(url.lastPathComponent)

      return nil
    }

    let preview = await VideoPreview.load(url)

    return TerminalAttachment(video: url, duration: preview.duration, frame: preview.frame)
  }

  /// Keeps it with Visor, on the same Mac as the terminal, and answers where it is.
  func upload(number: Int, with client: VisorClient) async throws -> UploadedFile {
    switch media {
    case .image(let image):
      let name = "photo-\(number).\(image.mimeType == "image/png" ? "png" : "jpg")"
      let file = FileManager.default.temporaryDirectory.appending(path: "\(UUID().uuidString)-\(name)")

      defer { try? FileManager.default.removeItem(at: file) }

      try Data(base64Encoded: image.data)?.write(to: file)

      return try await client.upload(file, name: name, terminal: true)
    case .video(let url, _, _):
      return try await client.upload(url, name: "video-\(number).\(url.pathExtension.lowercased())", terminal: true)
    }
  }
}
