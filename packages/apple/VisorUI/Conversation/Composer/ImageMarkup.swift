import SwiftUI
import VisorKit

struct ImageMarkupView: View {
  @Environment(\.dismiss) private var dismiss
  let attachment: ImageAttachment
  let done: (ImageAttachment) -> Void
  @State private var picture: CGImage?
  @State private var marks: [MarkupShape] = []
  @State private var tool: MarkupTool = .arrow
  @State private var stroke: [CGPoint] = []
  @State private var labelAt: CGPoint?
  @State private var failed = false

  init(attachment: ImageAttachment, done: @escaping (ImageAttachment) -> Void) {
    self.attachment = attachment
    self.done = done
    _picture = State(initialValue: attachment.picture())
  }

  var body: some View {
    screen.choiceSheet(isPresented: labelling, anchor: .point(.center), arrowEdge: .top) {
      InputSheet("Add a label", placeholder: "Label", action: "Add") { text in
        if let at = labelAt { marks.append(.label(text, at: at)) }
      }
    }
    .alert("Couldn't save markup", isPresented: $failed) {
      Button("OK", role: .cancel) {}
    } message: {
      Text("Try again or cancel to keep the original picture.")
    }
  }

  @ViewBuilder private var canvas: some View {
    if let picture {
      MarkupCanvas(picture: picture, marks: marks, drawing: drawing, stroke: $stroke, ended: ended)
    } else {
      Label("Picture unavailable", systemImage: "photo.badge.exclamationmark").foregroundStyle(Palette.muted)
    }
  }

  #if os(macOS)
    private var screen: some View {
      DeskSheet("Mark up", width: 860) {
        if picture != nil {
          HStack {
            DeskSegments(
              label: "Drawing tool", selection: $tool, choices: MarkupTool.allCases.map { ($0, Self.name($0)) })
            Spacer(minLength: Space.md)
            Button("Undo", systemImage: "arrow.uturn.backward") { _ = marks.popLast() }
              .buttonStyle(BoardButtonStyle())
              .keyboardShortcut("z", modifiers: .command)
              .disabled(marks.isEmpty)
          }
        }

        canvas.frame(maxWidth: .infinity).frame(height: 400)
      } actions: {
        Button("Clear") { marks = [] }.disabled(marks.isEmpty)
        Button("Done", action: finish)
          .buttonStyle(BoardButtonStyle(prominent: true))
          .keyboardShortcut(.defaultAction)
          .disabled(marks.isEmpty)
      }
    }
  #else
    private var screen: some View {
      NavigationStack {
        canvas
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .screenBackground()
          .barBackground(Palette.bg)
          .navigationTitle("Mark up")
          .inlineBarTitle()
          .barItems {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
            ToolbarItem(placement: .barTrailing) {
              Button("Undo", systemImage: "arrow.uturn.backward") { _ = marks.popLast() }.disabled(marks.isEmpty)
            }
            ToolbarItem(placement: .confirmationAction) {
              Button("Done", action: finish).disabled(marks.isEmpty)
            }
          }
          .safeAreaInset(edge: .bottom) { if picture != nil { tools } }
      }
    }

    private var tools: some View {
      HStack(spacing: 4) {
        ForEach(MarkupTool.allCases, id: \.self) { choice in
          Button {
            tool = choice
          } label: {
            Image(systemName: Self.symbol(choice)).font(ChatFont.body.weight(.semibold))
              .foregroundStyle(tool == choice ? Color(cgColor: MarkupStyle.red) : Palette.text)
              .frame(width: 48, height: 44)
              .background(tool == choice ? Palette.panelLight : .clear, in: .capsule)
          }
          .buttonStyle(.plain)
          .hint(Self.name(choice))
          .accessibilityAddTraits(tool == choice ? .isSelected : [])
        }
      }
      .padding(4)
      .controlGlass(in: .capsule, interactive: false)
      .padding(.bottom, 8)
    }

    private static func symbol(_ tool: MarkupTool) -> String {
      switch tool {
      case .arrow: "arrow.up.right"
      case .rectangle: "rectangle"
      case .ellipse: "circle"
      case .pen: "scribble"
      case .label: "textformat"
      }
    }
  #endif

  private var drawing: MarkupShape? { MarkupShape.dragged(tool, along: stroke, minimum: 0) }

  private var labelling: Binding<Bool> {
    Binding {
      labelAt != nil
    } set: {
      if !$0 { labelAt = nil }
    }
  }

  private func ended() {
    defer { stroke = [] }

    if tool == .label {
      labelAt = stroke.last

      return
    }

    guard let picture else { return }

    let style = MarkupStyle(size: CGSize(width: picture.width, height: picture.height))

    if let mark = MarkupShape.dragged(tool, along: stroke, minimum: style.lineWidth * 3) { marks.append(mark) }
  }

  private func finish() {
    guard let marked = attachment.markedUp(marks) else {
      failed = true

      return
    }

    done(marked)
    dismiss()
  }

  private static func name(_ tool: MarkupTool) -> String {
    switch tool {
    case .arrow: "Arrow"
    case .rectangle: "Box"
    case .ellipse: "Circle"
    case .pen: "Pen"
    case .label: "Label"
    }
  }
}

/// The picture fitted to the screen with its marks over it, drawn through the same Core Graphics
/// renderer `markedUp` uses so the preview and the sent picture match pixel for pixel.
private struct MarkupCanvas: View {
  let picture: CGImage
  let marks: [MarkupShape]
  let drawing: MarkupShape?
  @Binding var stroke: [CGPoint]
  let ended: () -> Void

  private var size: CGSize { CGSize(width: picture.width, height: picture.height) }

  var body: some View {
    GeometryReader { geometry in
      let scale = min(geometry.size.width / size.width, geometry.size.height / size.height)
      let fitted = CGSize(width: size.width * scale, height: size.height * scale)

      Image(decorative: picture, scale: 1).resizable()
        .overlay {
          Canvas { context, _ in
            guard scale > 0 else { return }

            context.scaleBy(x: scale, y: scale)
            context.withCGContext { cg in
              MarkupStyle.draw(marks + [drawing].compactMap(\.self), in: cg, size: size)
            }
          }
        }
        .frame(width: fitted.width, height: fitted.height)
        .contentShape(.rect)
        .gesture(
          DragGesture(minimumDistance: 0)
            .onChanged { value in
              guard scale > 0 else { return }

              stroke.append(
                CGPoint(
                  x: min(max(value.location.x / scale, 0), size.width),
                  y: min(max(value.location.y / scale, 0), size.height)))
            }
            .onEnded { _ in ended() }
        )
        .accessibilityLabel("Picture to mark up")
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}
