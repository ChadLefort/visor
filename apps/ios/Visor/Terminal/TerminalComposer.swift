import Observation
import PhotosUI
import SwiftUI
import TerminalCore
import UIKit
import VisorKit

enum TerminalDraftKey {
  static func rex(server: String?, session: String, block: String) -> String {
    "terminal:\(server ?? "home"):\(session):\(block)"
  }

  static func shell(server: String?, id: String) -> String {
    "shell:\(server ?? "home"):\(id)"
  }
}

@MainActor
@Observable
final class TerminalDraftState {
  var text = ""
  var attachments: [TerminalAttachment] = []
  var uploading: Set<UUID> = []
  var attaching = false
  var sending = false
  @ObservationIgnored private(set) var loadedKey: String?

  var canSend: Bool {
    (!text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !attachments.isEmpty) && !sending
  }

  func load(key: String) {
    guard loadedKey != key else { return }

    loadedKey = key
    text = DraftStore.shared.draft(for: key)
    attachments = TerminalAttachmentStore.shared.attachments(for: key)

    #if DEBUG
      if attachments.isEmpty, let path = DemoMode.terminalPhoto,
        let image = UIImage(contentsOfFile: path),
        let attachment = ImageAttachments.attachment(image)
      {
        attachments = [TerminalAttachment(image: attachment)]
      }
    #endif
  }

  func tray(onDismiss: (() -> Void)? = nil) -> AttachmentTray? {
    guard !attachments.isEmpty else { return nil }

    return AttachmentTray(
      items: attachments.map { $0.thumb(uploading: uploading.contains($0.id)) },
      remove: { [weak self] index in
        guard let self, self.attachments.indices.contains(index) else { return }

        self.attachments.remove(at: index)
      },
      markUp: { [weak self] index, image in
        guard let self, self.attachments.indices.contains(index) else { return }

        self.attachments[index] = TerminalAttachment(image: image)
      },
      onDismiss: onDismiss)
  }

  func send(key: String, dictation: Dictation, to session: TerminalSession, app: AppModel) {
    if dictation.active { dictation.cancel() }

    let message = text
    let pending = attachments

    sending = true
    uploading = Set(pending.map(\.id))

    Task {
      defer {
        sending = false
        uploading = []
      }

      let sent = await TerminalPromptSender.send(
        text: message, attachments: pending, to: session, app: app,
        onUploaded: { uploading.remove($0) })

      guard sent else { return }

      TerminalAttachmentStore.shared.clear(sent: message, attachments: Set(pending.map(\.id)), for: key)

      if loadedKey == key {
        text = DraftStore.shared.draft(for: key)
        attachments = TerminalAttachmentStore.shared.attachments(for: key)
      }
    }
  }
}

struct TerminalComposer: View {
  @Environment(AppModel.self) private var app
  let host: TerminalHost
  @State private var draft = TerminalDraftState()
  var focused: FocusState<Bool>.Binding

  private var draftKey: String {
    let server = app.client?.server.origin.absoluteString

    switch host.place {
    case .rex(let workspace):
      return TerminalDraftKey.rex(server: server, session: workspace.session, block: workspace.block)
    case .shell(let shell, _):
      return TerminalDraftKey.shell(server: server, id: shell?.id ?? "sample")
    }
  }

  var body: some View {
    @Bindable var draft = draft

    ComposerCard(
      text: $draft.text, focused: focused, placeholder: "Write to the terminal", mode: .terminal(back: back),
      dictation: host.keyboard.dictation, canSend: draft.canSend, attach: { draft.attaching = true },
      tray: draft.tray(onDismiss: refocus), showDictationAlert: false, send: send
    )
    .padding(.horizontal, 8)
    .padding(.bottom, 4)
    .terminalDrafts(key: draftKey, draft: draft)
    .onAppear { focused.wrappedValue = true }
    .terminalAttachmentPickers(draft: draft, draftKey: draftKey, onDismiss: refocus)
  }

  // The composer shows only while its field has focus, which a sheet over it takes away.
  private func refocus() { focused.wrappedValue = true }

  private func back() {
    if host.keyboard.dictation.active { host.keyboard.dictation.cancel() }

    host.keyboard.composing = false
    host.showKeyboard()
  }

  private func send() {
    draft.send(key: draftKey, dictation: host.keyboard.dictation, to: host.session, app: app)
  }
}

/// Keeps unsent terminal photo and video attachments per pane across pane switches and composer toggles.
@MainActor
final class TerminalAttachmentStore {
  static let shared = TerminalAttachmentStore()

  private var cache = DraftCache<[TerminalAttachment]>(limit: 16)

  private init() {}

  func attachments(for key: String) -> [TerminalAttachment] {
    cache[key] ?? []
  }

  func set(_ attachments: [TerminalAttachment], for key: String) {
    let previous = cache[key] ?? []
    let keptIds = Set(attachments.map(\.id))

    for old in previous where !keptIds.contains(old.id) { old.discard() }

    if attachments.isEmpty {
      cache.remove(key)

      return
    }

    for evicted in cache.set(attachments, for: key) {
      for item in evicted { item.discard() }
    }
  }

  func append(_ additions: [TerminalAttachment], for key: String) {
    guard !additions.isEmpty else { return }

    set(attachments(for: key) + additions, for: key)
  }

  /// Takes what was sent out of a pane's draft, leaving what the owner added while it went.
  func clear(sent message: String, attachments sent: Set<UUID>, for key: String) {
    DraftStore.shared.set(DraftText.remaining(after: message, in: DraftStore.shared.draft(for: key)), for: key)
    set(attachments(for: key).filter { !sent.contains($0.id) }, for: key)
  }
}

private struct TerminalDraftSync: ViewModifier {
  let key: String
  let draft: TerminalDraftState

  func body(content: Content) -> some View {
    content
      .task(id: key) { draft.load(key: key) }
      .onChange(of: draft.text) { _, next in
        guard draft.loadedKey == key else { return }

        DraftStore.shared.set(next, for: key)
      }
      .onChange(of: draft.attachments.map(\.id)) { _, _ in
        guard draft.loadedKey == key else { return }

        TerminalAttachmentStore.shared.set(draft.attachments, for: key)
      }
  }
}

/// Uploads terminal attachments and sends them with the prompt using bracketed paste spaced 150 ms apart.
enum TerminalPromptSender {
  static func send(
    text: String, attachments: [TerminalAttachment], to session: TerminalSession, app: AppModel,
    onUploaded: (UUID) -> Void = { _ in }
  ) async -> Bool {
    let message = text.trimmingCharacters(in: .whitespacesAndNewlines)
    var paths: [String] = []

    for (index, attachment) in attachments.enumerated() {
      guard
        let file = await app.attempt(
          "Couldn't upload the \(attachment.noun)", { try await attachment.upload(number: index + 1, with: $0) })
      else { return false }

      onUploaded(attachment.id)
      paths.append(file.path)
    }

    let terminal = session.terminal
    var pieces = paths.flatMap { [terminal.paste($0), Array(" ".utf8)] }

    if !message.isEmpty { pieces.append(terminal.paste(message)) }

    pieces.append(terminal.encode(.enter, modifiers: []))

    await session.send(apart: pieces)

    for attachment in attachments { attachment.discard() }

    return true
  }

  /// Sends encoded question answer steps to the terminal, spaced ~60 ms apart so TUIs never drop arrows or Enter.
  static func send(steps: [TerminalChatKeyStep], to session: TerminalSession) async {
    guard !steps.isEmpty else { return }

    let terminal = session.terminal
    let pieces: [[UInt8]] = steps.map { step in
      switch step {
      case .raw(let data): Array(data.utf8)
      case .paste(let text): terminal.paste(text)
      }
    }

    await session.send(apart: pieces, spacing: .milliseconds(60))
  }
}

private struct TerminalAttachmentPickers: ViewModifier {
  @Environment(AppModel.self) private var app
  @Bindable var draft: TerminalDraftState
  let draftKey: String
  let onDismiss: () -> Void
  @State private var chosen: AttachmentSheet.Choice?
  @State private var picked: [PhotosPickerItem] = []
  @State private var choosingPhotos = false
  @State private var takingPhoto = false

  func body(content: Content) -> some View {
    content
      // The picker opens once this sheet has gone, since one sheet can't open over another.
      .sheet(isPresented: $draft.attaching, onDismiss: openChosen) {
        // The agent in a terminal reads photos and videos from their paths, and nothing else.
        AttachmentSheet(choices: [.camera, .photos], videos: true) { choice in
          chosen = choice
          draft.attaching = false
        }
      }
      .fullScreenCover(isPresented: $takingPhoto, onDismiss: onDismiss) {
        CameraPicker(videos: true) { shot in
          let targetKey = draftKey

          switch shot {
          case .photo(let image):
            if let attachment = ImageAttachments.attachment(image) {
              append([TerminalAttachment(image: attachment)], for: targetKey)
            }
          case .video(let url):
            Task {
              guard let attachment = await TerminalAttachment.video(url, app: app) else { return }

              append([attachment], for: targetKey)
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
        if !open { onDismiss() }
      }
      .onChange(of: picked) { _, items in
        guard !items.isEmpty else { return }

        // Emptied so the picker opens with nothing chosen, and a second pick doesn't bring the first back.
        picked = []
        let targetKey = draftKey

        Task {
          let loaded = await TerminalAttachment.load(items, app: app)

          append(loaded, for: targetKey)
        }
      }
  }

  private func append(_ loaded: [TerminalAttachment], for targetKey: String) {
    guard !loaded.isEmpty else { return }

    TerminalAttachmentStore.shared.append(loaded, for: targetKey)

    if draft.loadedKey == targetKey {
      draft.attachments = TerminalAttachmentStore.shared.attachments(for: targetKey)
    }
  }

  private func openChosen() {
    switch chosen {
    case .camera: takingPhoto = true
    case .photos: choosingPhotos = true
    case .file, .link, .folder, nil: onDismiss()
    }

    chosen = nil
  }
}

extension View {
  func terminalDrafts(key: String, draft: TerminalDraftState) -> some View {
    modifier(TerminalDraftSync(key: key, draft: draft))
  }

  func terminalAttachmentPickers(
    draft: TerminalDraftState, draftKey: String, onDismiss: @escaping () -> Void = {}
  ) -> some View {
    modifier(TerminalAttachmentPickers(draft: draft, draftKey: draftKey, onDismiss: onDismiss))
  }
}

struct TerminalAttachment: Identifiable {
  enum Media {
    case image(ImageAttachment)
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
