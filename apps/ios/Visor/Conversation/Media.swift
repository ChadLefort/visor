import SwiftUI
import VisorKit

/// A picture the conversation shows: one sent with a message or brought back by a tool, or one the
/// server serves, like a photo attached as a file or a picture on this Mac a reply points at.
enum Picture: Hashable, Identifiable {
  case attached(ImageAttachment)
  case served(String)

  var id: String {
    switch self {
    case .attached(let image): "attached:\(image.data.count):\(image.data.suffix(48))"
    case .served(let source): source
    }
  }
}

/// Pictures decoded or downloaded once, and attached files fetched once to open.
@MainActor
final class MediaStore {
  static let shared = MediaStore()
  private let pictures = NSCache<NSString, UIImage>()

  func cached(_ picture: Picture) -> UIImage? {
    if let image = pictures.object(forKey: picture.id as NSString) { return image }

    guard case .attached(let attachment) = picture, let data = attachment.bytes, let image = UIImage(data: data)
    else { return nil }

    pictures.setObject(image, forKey: picture.id as NSString)

    return image
  }

  func load(_ picture: Picture, _ client: VisorClient?) async throws -> UIImage {
    if let image = cached(picture) { return image }

    guard case .served(let source) = picture, let client else { throw CocoaError(.fileReadCorruptFile) }
    guard let image = UIImage(data: try await client.download(source)) else { throw CocoaError(.fileReadCorruptFile) }

    pictures.setObject(image, forKey: picture.id as NSString)

    return image
  }

  /// The file on the phone, fetched the first time and named as it was sent, so a preview knows its type.
  func file(_ file: UploadedFile.Listed, _ client: VisorClient) async throws -> URL {
    let folder = FileManager.default.temporaryDirectory.appending(
      path: "uploads/\(file.id)", directoryHint: .isDirectory)
    let url = folder.appending(path: file.name)

    if FileManager.default.fileExists(atPath: url.path()) { return url }

    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try await client.download(file.source).write(to: url)

    return url
  }
}

/// One picture, fitted or filling its frame, with a placeholder while it loads.
struct PictureView: View {
  @Environment(AppModel.self) private var app
  let picture: Picture
  var fill = false
  var radius: CGFloat = 14
  @State private var image = Resource<UIImage>()

  var body: some View {
    Group {
      if let image = image.value {
        Image(uiImage: image).resizable().aspectRatio(contentMode: fill ? .fill : .fit)
          .clipShape(.rect(cornerRadius: fill ? 0 : radius))
      } else if image.problem != nil {
        Label("Picture unavailable", systemImage: "photo.badge.exclamationmark")
          .font(.footnote)
          .foregroundStyle(Palette.muted)
          .frame(maxWidth: .infinity, minHeight: 80)
          .background(Palette.panelLight)
      } else {
        Palette.panelLight.aspectRatio(4 / 3, contentMode: .fit).ghost(label: "Loading the picture")
      }
    }
    .task(id: picture) { await image.load(picture, app.client) }
  }
}

extension Resource where Value == UIImage {
  /// A picture from the media store, at once when it's cached.
  func load(_ picture: Picture, _ client: VisorClient?) async {
    if let cached = MediaStore.shared.cached(picture) { return set(cached) }

    await load(client) { try await MediaStore.shared.load(picture, $0) }
  }
}

/// A message's or a tool's pictures: one shown large, several as a row of thumbnails, each opening
/// full screen.
struct Pictures: View {
  let pictures: [Picture]
  @State private var opened: Opened?

  struct Opened: Identifiable {
    let index: Int
    var id: Int { index }
  }

  var body: some View {
    Group {
      if pictures.count == 1, let picture = pictures.first {
        Button {
          opened = Opened(index: 0)
        } label: {
          PictureView(picture: picture).frame(maxWidth: 420, maxHeight: 480, alignment: .leading)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Open the picture")
      } else if !pictures.isEmpty {
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: 8) {
            ForEach(Array(pictures.enumerated()), id: \.offset) { index, picture in
              Button {
                opened = Opened(index: index)
              } label: {
                PictureView(picture: picture, fill: true)
                  .frame(width: 140, height: 140)
                  .clipShape(.rect(cornerRadius: 12))
              }
              .buttonStyle(.plain)
              .accessibilityLabel("Open picture \(index + 1)")
            }
          }
        }
      }
    }
    .fullScreenCover(item: $opened) { PictureViewer(pictures: pictures, selection: $0.index) }
  }
}

/// Pictures full screen, swiped between, pinched and double-tapped to zoom, to copy or share.
struct PictureViewer: View {
  @Environment(\.dismiss) private var dismiss
  let pictures: [Picture]
  @State var selection: Int
  @State private var loaded: [Int: UIImage] = [:]

  var body: some View {
    NavigationStack {
      TabView(selection: $selection) {
        ForEach(Array(pictures.enumerated()), id: \.offset) { index, picture in
          ZoomablePicture(picture: picture) { loaded[index] = $0 }.tag(index)
        }
      }
      .tabViewStyle(.page(indexDisplayMode: pictures.count > 1 ? .always : .never))
      .screenBackground()
      .toolbarBackground(Palette.bg, for: .navigationBar)
      .ignoresSafeArea(edges: .bottom)
      .navigationTitle(pictures.count > 1 ? "\(selection + 1) of \(pictures.count)" : "")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          Button("Close", systemImage: "xmark") { dismiss() }
        }

        if let image = loaded[selection] {
          ToolbarItem(placement: .topBarTrailing) {
            Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.image = image }
          }
          ToolbarItem(placement: .topBarTrailing) {
            ShareLink(item: Image(uiImage: image), preview: SharePreview("Picture", image: Image(uiImage: image)))
          }
        }
      }
    }
  }
}

/// A picture loaded, then zoomable.
private struct ZoomablePicture: View {
  @Environment(AppModel.self) private var app
  let picture: Picture
  let loaded: (UIImage) -> Void
  @State private var image = Resource<UIImage>()

  var body: some View {
    Group {
      if let image = image.value {
        ZoomingImage(image: image)
      } else if image.problem != nil {
        Label("Picture unavailable", systemImage: "photo.badge.exclamationmark").foregroundStyle(Palette.muted)
      } else {
        SentinelLoading()
      }
    }
    .task(id: picture) {
      await image.load(picture, app.client)

      if let loaded = image.value { self.loaded(loaded) }
    }
  }
}

private struct ZoomingImage: UIViewRepresentable {
  let image: UIImage

  func makeUIView(context: Context) -> UIScrollView {
    let scroll = UIScrollView()
    let view = UIImageView(image: image)

    view.contentMode = .scaleAspectFit
    view.translatesAutoresizingMaskIntoConstraints = false
    scroll.addSubview(view)
    NSLayoutConstraint.activate([
      view.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor),
      view.heightAnchor.constraint(equalTo: scroll.frameLayoutGuide.heightAnchor),
      view.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor),
      view.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor),
      view.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor),
      view.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor),
    ])
    scroll.delegate = context.coordinator
    scroll.minimumZoomScale = 1
    scroll.maximumZoomScale = 5
    scroll.showsHorizontalScrollIndicator = false
    scroll.showsVerticalScrollIndicator = false

    let twice = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.zoom(_:)))

    twice.numberOfTapsRequired = 2
    scroll.addGestureRecognizer(twice)
    context.coordinator.view = view

    return scroll
  }

  func updateUIView(_ scroll: UIScrollView, context: Context) {}

  func makeCoordinator() -> Coordinator { Coordinator() }

  final class Coordinator: NSObject, UIScrollViewDelegate {
    weak var view: UIView?

    func viewForZooming(in scrollView: UIScrollView) -> UIView? { view }

    @objc func zoom(_ tap: UITapGestureRecognizer) {
      guard let scroll = tap.view as? UIScrollView else { return }

      if scroll.zoomScale > 1 {
        scroll.setZoomScale(1, animated: true)
      } else {
        let point = tap.location(in: view)
        let size = CGSize(width: scroll.bounds.width / 3, height: scroll.bounds.height / 3)

        scroll.zoom(
          to: CGRect(x: point.x - size.width / 2, y: point.y - size.height / 2, width: size.width, height: size.height),
          animated: true)
      }
    }
  }
}

/// The files a message lists: photos as pictures, and the rest as chips that open full screen in the
/// app's own viewer.
struct AttachedFiles: View {
  @Environment(AppModel.self) private var app
  let files: [UploadedFile.Listed]
  @State private var opened: OpenedFile?
  @State private var opening: String?

  var body: some View {
    let photos = files.filter { $0.kind == .image }

    VStack(alignment: .leading, spacing: 8) {
      if !photos.isEmpty { Pictures(pictures: photos.map { .served($0.source) }) }

      ForEach(files.filter { $0.kind != .image }) { file in
        Button {
          open(file)
        } label: {
          HStack(spacing: 10) {
            Group {
              if opening == file.id {
                ProgressView().controlSize(.small)
              } else {
                Image(systemName: Self.symbol(file.kind))
              }
            }
            .foregroundStyle(Palette.accent)
            .frame(width: 20)

            Text(file.name).foregroundStyle(Palette.text).lineLimit(1)
            Text(file.size).foregroundStyle(Palette.dim)
          }
          .font(.subheadline)
          .padding(.horizontal, 12)
          .padding(.vertical, 9)
          .background(Palette.panelDark, in: .capsule)
          .overlay(Capsule().stroke(Palette.borderSubtle))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Open \(file.name)")
      }
    }
    .fullScreenCover(item: $opened) { FileViewer(opened: $0) }
  }

  private static func symbol(_ kind: MediaKind) -> String {
    switch kind {
    case .video: "play.rectangle"
    case .audio: "waveform"
    case .image: "photo"
    case .document: "doc"
    }
  }

  private func open(_ file: UploadedFile.Listed) {
    guard let client = app.client else { return }

    opening = file.id

    Task {
      defer { opening = nil }

      do {
        opened = OpenedFile(file: file, url: try await MediaStore.shared.file(file, client))
      } catch {
        app.failure = "\(file.name) didn't open. \(error.localizedDescription)"
      }
    }
  }
}
