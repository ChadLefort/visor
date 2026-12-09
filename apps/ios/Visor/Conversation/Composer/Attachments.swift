import AVFoundation
import PhotosUI
import SwiftUI
import VisorKit

struct AttachmentSheet: View {
  enum Choice { case camera, photos, file, link, directory }

  var choices: Set<Choice> = [.camera, .photos, .file, .link]
  var videos = false
  var directory: String?
  let choose: (Choice) -> Void

  var body: some View {
    NavigationStack {
      List {
        Section {
          if choices.contains(.camera), UIImagePickerController.isSourceTypeAvailable(.camera) {
            option("Camera", detail: videos ? "Take a photo or video" : "Take a new photo", systemImage: "camera") {
              choose(.camera)
            }
          }

          if choices.contains(.photos) {
            option(
              videos ? "Photo or video" : "Photo", detail: "Choose from your library", systemImage: "photo.on.rectangle"
            ) {
              choose(.photos)
            }
          }

          if choices.contains(.file) {
            option("File", detail: "Upload a file to Visor", systemImage: "doc") { choose(.file) }
          }
        }

        if choices.contains(.link) {
          Section {
            option("Link", detail: "A ticket, pull request, todo or event", systemImage: "link") { choose(.link) }
          }
        }

        if choices.contains(.directory) {
          Section {
            option("Directory", detail: directory ?? "No directory", systemImage: "folder") { choose(.directory) }
          }
        }
      }
      .navigationTitle("Add attachment")
      .navigationBarTitleDisplayMode(.inline)
    }
    .presentationDetents([.medium])
    .presentationDragIndicator(.visible)
  }

  private func option(_ title: String, detail: String, systemImage: String, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Label {
        VStack(alignment: .leading, spacing: 2) {
          Text(title).foregroundStyle(Palette.text)
          Text(detail).font(.subheadline).foregroundStyle(Palette.muted)
        }
      } icon: {
        Image(systemName: systemImage).foregroundStyle(Palette.accent)
      }
    }
  }
}

struct CameraPicker: UIViewControllerRepresentable {
  enum Shot {
    case photo(ImageAttachment)
    case video(URL)
  }

  var videos = false
  let taken: (Shot) -> Void
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss

  func makeUIViewController(context: Context) -> UIImagePickerController {
    let picker = UIImagePickerController()

    picker.sourceType = .camera
    picker.mediaTypes = videos ? [UTType.image.identifier, UTType.movie.identifier] : [UTType.image.identifier]
    picker.delegate = context.coordinator

    return picker
  }

  func updateUIViewController(_ picker: UIImagePickerController, context: Context) {}

  func makeCoordinator() -> Coordinator { Coordinator(self) }

  final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    let parent: CameraPicker

    init(_ parent: CameraPicker) {
      self.parent = parent
    }

    func imagePickerController(
      _ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
    ) {
      if let recorded = info[.mediaURL] as? URL {
        do {
          let movie = try PickedMovie.keep(recorded)

          parent.taken(.video(movie.url))
        } catch {
          parent.app.failure = "Couldn't keep the video. \(error.localizedDescription)"
        }
      } else if let image = info[.originalImage] as? UIImage {
        if let attachment = ImageAttachments.attachment(image) {
          parent.taken(.photo(attachment))
        } else {
          parent.app.failure = "Couldn't attach the photo."
        }
      }

      parent.dismiss()
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
      parent.dismiss()
    }
  }
}

struct AttachmentThumb: Identifiable {
  enum Picture {
    case encoded(ImageAttachment)
    case decoded(UIImage)
  }

  let id: String
  let picture: Picture?
  var duration: Double?
  var uploading = false
}

struct AttachmentTray: View {
  static let size: CGFloat = 72

  let items: [AttachmentThumb]
  let remove: (Int) -> Void
  var markUp: ((Int, ImageAttachment) -> Void)?
  var comment: AttachedComment?
  var onDismiss: (() -> Void)?
  @State private var marking: Marking?

  private struct Marking: Identifiable {
    let index: Int
    let image: ImageAttachment

    var id: Int { index }
  }

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        if let comment { comment }

        ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
          Thumbnail(item: item, open: opener(index, item)) { remove(index) }
        }
      }
    }
    .padding(.top, 2)
    .fullScreenCover(item: $marking, onDismiss: onDismiss) { marking in
      ImageMarkupView(attachment: marking.image) { markUp?(marking.index, $0) }
    }
  }

  private func opener(_ index: Int, _ item: AttachmentThumb) -> (() -> Void)? {
    guard markUp != nil, !item.uploading, case .encoded(let image) = item.picture else { return nil }

    return { marking = Marking(index: index, image: image) }
  }

  private struct Thumbnail: View {
    let item: AttachmentThumb
    let open: (() -> Void)?
    let remove: () -> Void

    var body: some View {
      opening
        .overlay {
          if let duration = item.duration { videoMarks(duration) }
        }
        .overlay {
          if item.uploading {
            ProgressView().tint(.white).frame(maxWidth: .infinity, maxHeight: .infinity).background(
              .black.opacity(0.45)
            )
            .clipShape(.rect(cornerRadius: 14))
          }
        }
        .overlay(alignment: .topTrailing) {
          if !item.uploading {
            Button(action: remove) {
              Image(systemName: "xmark").font(.system(size: 10, weight: .bold)).foregroundStyle(.white)
                .frame(width: 20, height: 20).background(.black.opacity(0.6), in: .circle)
                .overlay { Circle().stroke(.white.opacity(0.3), lineWidth: 1) }
                .frame(width: 32, height: 32).contentShape(.rect)
            }
            .accessibilityLabel(item.duration == nil ? "Remove photo" : "Remove video")
          }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(item.duration == nil ? "attached-photo" : "attached-video")
    }

    @ViewBuilder private var opening: some View {
      let framed =
        picture
        .frame(width: AttachmentTray.size, height: AttachmentTray.size)
        .clipShape(.rect(cornerRadius: 14))
        .contentShape(.rect(cornerRadius: 14))

      if let open {
        Button(action: open) { framed }.buttonStyle(.plain).accessibilityLabel("Mark up photo")
      } else {
        framed
      }
    }

    @ViewBuilder private var picture: some View {
      switch item.picture {
      case .encoded(let image):
        if let data = image.bytes, let ui = UIImage(data: data) {
          Image(uiImage: ui).resizable().scaledToFill()
        } else {
          Palette.panelLight
        }
      case .decoded(let ui): Image(uiImage: ui).resizable().scaledToFill()
      case nil: Palette.panelLight.overlay { Image(systemName: "film").foregroundStyle(Palette.muted) }
      }
    }

    private func videoMarks(_ duration: Double) -> some View {
      ZStack(alignment: .bottomLeading) {
        Image(systemName: "play.fill").font(.system(size: 12)).foregroundStyle(.white)
          .frame(width: 28, height: 28).background(.black.opacity(0.5), in: .circle)
          .frame(maxWidth: .infinity, maxHeight: .infinity)

        Text(MediaKind.clock(duration)).font(.caption2.monospacedDigit().weight(.medium)).foregroundStyle(.white)
          .padding(.horizontal, 5).padding(.vertical, 1).background(.black.opacity(0.55), in: .capsule).padding(5)
      }
    }
  }
}

struct AttachedComment: View {
  let text: String
  let remove: () -> Void

  var body: some View {
    HStack(alignment: .top, spacing: 6) {
      Image(systemName: "text.bubble").font(.caption).foregroundStyle(Palette.dim)
      Text(text).font(.caption).foregroundStyle(Palette.muted).lineLimit(3)
    }
    .padding(.leading, 10)
    .padding(.trailing, 22)
    .padding(.vertical, 9)
    .frame(width: 168, height: AttachmentTray.size, alignment: .topLeading)
    .background(Palette.panelLight, in: .rect(cornerRadius: 14))
    .overlay(alignment: .topTrailing) {
      Button(action: remove) {
        Image(systemName: "xmark").font(.system(size: 9, weight: .bold)).foregroundStyle(Palette.muted)
          .frame(width: 28, height: 28).contentShape(.rect)
      }
      .accessibilityLabel("Remove comment")
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("attached-comment")
  }
}

/// A picked video, kept as the file the library gave and not read into memory.
struct PickedMovie: Transferable {
  let url: URL

  static var transferRepresentation: some TransferRepresentation {
    FileRepresentation(contentType: .movie) { movie in
      SentTransferredFile(movie.url)
    } importing: { received in
      try keep(received.file)
    }
  }

  // oxlint-disable-next-line visor/comments
  // The picker deletes its copy once it's handed over.
  static func keep(_ file: URL) throws -> PickedMovie {
    let directory = FileManager.default.temporaryDirectory.appending(path: "picked-\(UUID().uuidString)")

    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)

    let copy = directory.appending(path: file.lastPathComponent)

    try FileManager.default.copyItem(at: file, to: copy)

    return PickedMovie(url: copy)
  }

  static func discard(_ url: URL) {
    try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
  }
}

enum VideoPreview {
  static func load(_ url: URL) async -> (frame: UIImage?, duration: Double) {
    let asset = AVURLAsset(url: url)
    let generator = AVAssetImageGenerator(asset: asset)

    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: AttachmentTray.size * 3, height: AttachmentTray.size * 3)

    let frame = try? await generator.image(at: .zero).image
    let seconds = (try? await asset.load(.duration).seconds) ?? 0

    return (frame.map { UIImage(cgImage: $0) }, seconds)
  }
}

enum ImageAttachments {
  static func load(_ items: [PhotosPickerItem], onFailure: (String) -> Void) async -> [ImageAttachment] {
    var images: [ImageAttachment] = []
    var failed = 0

    for item in items.prefix(AttachmentLimits.server.images) {
      do {
        guard let data = try await item.loadTransferable(type: Data.self), let image = ImageAttachment.shrunk(data)
        else {
          failed += 1

          continue
        }

        images.append(image)
      } catch {
        failed += 1
      }
    }

    if failed > 0 {
      onFailure(failed == 1 ? "Couldn't load the photo." : "Couldn't load \(failed) photos.")
    }

    return images
  }

  /// A photo just taken, through its JPEG so it keeps the way the camera held it.
  static func attachment(_ image: UIImage) -> ImageAttachment? {
    image.jpegData(compressionQuality: 1).flatMap(ImageAttachment.shrunk)
  }
}

enum Uploads {
  static func send(_ urls: [URL], client: VisorClient?, app: AppModel) async -> [UploadedFile] {
    guard let client else { return [] }

    var sent: [UploadedFile] = []

    for url in urls.prefix(AttachmentLimits.server.files) {
      let access = url.startAccessingSecurityScopedResource()

      defer { if access { url.stopAccessingSecurityScopedResource() } }

      let name = url.lastPathComponent

      if let file = await app.attempt("Couldn't upload \(name)", on: client, { try await $0.upload(url, name: name) }) {
        sent.append(file)
      }
    }

    return sent
  }
}

extension View {
  func attachmentPickers(
    _ attaching: Binding<Bool>, images: Binding<[ImageAttachment]>, files: Binding<[UploadedFile]>,
    client: VisorClient?, link: @escaping () -> Void, directory: (name: String?, pick: () -> Void)? = nil,
    added: @escaping () -> Void = {}
  ) -> some View {
    modifier(
      AttachmentPickers(
        attaching: attaching, videos: false,
        took: { shot in
          if case .photo(let image) = shot {
            images.wrappedValue.append(image)
            added()
          }
        },
        picked: { items, app in
          let loaded = await ImageAttachments.load(items) { app.failure = $0 }

          if !loaded.isEmpty {
            images.wrappedValue += loaded
            added()
          }
        },
        files: { urls, app in
          let sent = await Uploads.send(urls, client: client, app: app)

          if !sent.isEmpty {
            files.wrappedValue += sent
            added()
          }
        },
        link: link, directory: directory))
  }
}

struct AttachmentPickers: ViewModifier {
  @Environment(AppModel.self) private var app
  @Binding var attaching: Bool
  let videos: Bool
  let took: (CameraPicker.Shot) -> Void
  let picked: ([PhotosPickerItem], AppModel) async -> Void
  var files: (([URL], AppModel) async -> Void)?
  var link: (() -> Void)?
  var directory: (name: String?, pick: () -> Void)?
  var dismissed: () -> Void = {}
  @State private var chosen: AttachmentSheet.Choice?
  @State private var picking: [PhotosPickerItem] = []
  @State private var choosingPhotos = false
  @State private var choosingFiles = false
  @State private var takingPhoto = false

  func body(content: Content) -> some View {
    content
      // The picker opens once this sheet has gone, since one sheet can't open over another.
      .sheet(isPresented: $attaching, onDismiss: openChosen) {
        AttachmentSheet(choices: choices, videos: videos, directory: directory?.name) { choice in
          chosen = choice
          attaching = false
        }
      }
      .fullScreenCover(isPresented: $takingPhoto, onDismiss: dismissed) {
        CameraPicker(videos: videos, taken: took).ignoresSafeArea()
      }
      .photosPicker(
        isPresented: $choosingPhotos, selection: $picking, maxSelectionCount: AttachmentLimits.server.images,
        matching: videos ? .any(of: [.images, .videos]) : .images
      )
      .onChange(of: choosingPhotos) { _, open in
        if !open { dismissed() }
      }
      .onChange(of: picking) { _, items in
        guard !items.isEmpty else { return }

        // Emptied so the picker opens with nothing chosen, and a second pick doesn't bring the first back.
        picking = []

        Task { await picked(items, app) }
      }
      .fileImporter(isPresented: $choosingFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) {
        result in
        switch result {
        case .success(let urls): Task { await files?(urls, app) }
        case .failure(let error): app.failure = "Couldn't open the file. \(error.localizedDescription)"
        }
      }
  }

  private var choices: Set<AttachmentSheet.Choice> {
    var choices: Set<AttachmentSheet.Choice> = [.camera, .photos]

    if files != nil { choices.insert(.file) }

    if link != nil { choices.insert(.link) }

    if directory != nil { choices.insert(.directory) }

    return choices
  }

  private func openChosen() {
    switch chosen {
    case .camera: takingPhoto = true
    case .photos: choosingPhotos = true
    case .file: choosingFiles = true
    case .link: link?()
    case .directory: directory?.pick()
    case nil: dismissed()
    }

    chosen = nil
  }
}
