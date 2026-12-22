import SwiftUI
import UIKit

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
      .barItems {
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

struct ZoomingImage: UIViewRepresentable {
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
