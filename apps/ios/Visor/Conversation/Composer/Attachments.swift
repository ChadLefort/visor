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
    .drawer([.medium])
    .presentationDragIndicator(.visible)
  }

  private func option(_ title: String, detail: String, systemImage: String, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Label {
        VStack(alignment: .leading, spacing: 2) {
          Text(title).foregroundStyle(Palette.text)
          Text(detail).font(ChatFont.subheadline).foregroundStyle(Palette.muted)
        }
      } icon: {
        Image(systemName: systemImage).foregroundStyle(Palette.accent)
      }
    }
  }
}

struct CameraPicker: UIViewControllerRepresentable {
  var videos = false
  let taken: (TakenMedia) -> Void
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

extension ImageAttachments {
  /// A photo just taken, through its JPEG so it keeps the way the camera held it.
  static func attachment(_ image: UIImage) -> ImageAttachment? {
    image.jpegData(compressionQuality: 1).flatMap(ImageAttachment.shrunk)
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
