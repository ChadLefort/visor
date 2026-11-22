import PhotosUI
import SwiftUI
import TerminalCore
import VisorKit

/// The composer in the bar's place: the phone's own keyboard, with its corrections and dictation, and
/// photos for the agent in the terminal. Send uploads each photo to Visor and pastes its path on its
/// own, which an agent CLI like Claude Code turns into the image, then pastes the text and presses
/// Return. `>_` goes back to the terminal's keys.
struct TerminalComposer: View {
  @Environment(AppModel.self) private var app
  let host: TerminalHost
  @State private var text = ""
  @State private var images: [ImageAttachment] = []
  @State private var attaching = false
  @State private var chosen: AttachmentSheet.Choice?
  @State private var picked: [PhotosPickerItem] = []
  @State private var choosingPhotos = false
  @State private var takingPhoto = false
  @State private var sending = false
  @State private var dictation = Dictation()
  @FocusState private var focused: Bool

  var body: some View {
    let canSend = !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !images.isEmpty

    VStack(alignment: .leading, spacing: 8) {
      if !images.isEmpty { AttachedImages(images: $images) }

      ComposerCard(
        text: $text, focused: $focused, placeholder: "Write to the terminal", mode: .terminal(back: back),
        dictation: dictation, canSend: canSend && !sending, attach: { attaching = true }, send: send)
    }
    .padding(.horizontal, 8)
    .padding(.bottom, 4)
    .onAppear { focused = true }
    // The picker opens once this sheet has gone, since one sheet can't open over another.
    .sheet(isPresented: $attaching, onDismiss: openChosen) {
      // The agent in a terminal reads photos from their paths, and nothing else.
      AttachmentSheet(choices: [.camera, .photos]) { choice in
        chosen = choice
        attaching = false
      }
    }
    .fullScreenCover(isPresented: $takingPhoto) {
      CameraPicker { image in
        if let attachment = ImageAttachments.attachment(image) { images.append(attachment) }
      }
      .ignoresSafeArea()
    }
    .photosPicker(
      isPresented: $choosingPhotos, selection: $picked, maxSelectionCount: AttachmentLimits.server.images,
      matching: .images
    )
    .onChange(of: picked) { _, items in
      Task { images += await ImageAttachments.load(items) }
    }
  }

  private func openChosen() {
    switch chosen {
    case .camera: takingPhoto = true
    case .photos: choosingPhotos = true
    case .file, .link, nil: break
    }

    chosen = nil
  }

  private func back() {
    if dictation.listening { dictation.cancel() }

    host.keyboard.composing = false
    host.showKeyboard()
  }

  private func send() {
    let message = text.trimmingCharacters(in: .whitespacesAndNewlines)

    if dictation.listening { dictation.toggle(into: $text) }

    sending = true

    Task {
      defer { sending = false }

      var paths: [String] = []

      for (index, image) in images.enumerated() {
        guard
          let file = await app.attempt(
            "Couldn't upload the photo", { try await Self.upload(image, number: index + 1, with: $0) })
        else { return }

        paths.append(file.path)
      }

      // Each path as a paste of its own, with a space typed after it, then the text and Return.
      let session = host.session
      let terminal = session.terminal
      var pieces = paths.flatMap { [terminal.paste($0), Array(" ".utf8)] }

      if !message.isEmpty { pieces.append(terminal.paste(message)) }

      pieces.append(terminal.encode(.enter, modifiers: []))

      await session.send(apart: pieces)

      text = ""
      images = []
      picked = []
    }
  }

  /// Keeps a photo with Visor, on the same Mac as the terminal, and answers where it is.
  private static func upload(
    _ image: ImageAttachment, number: Int, with client: VisorClient
  ) async throws
    -> UploadedFile
  {
    let name = "photo-\(number).\(image.mimeType == "image/png" ? "png" : "jpg")"
    let file = FileManager.default.temporaryDirectory.appending(path: "\(UUID().uuidString)-\(name)")

    defer { try? FileManager.default.removeItem(at: file) }

    try Data(base64Encoded: image.data)?.write(to: file)

    return try await client.upload(file, name: name)
  }
}
