#if os(macOS)
  import SwiftUI
  import VisorKit

  struct DeskSheet<Mark: View, Content: View, Actions: View>: View {
    let title: String
    let subtitle: String?
    let width: CGFloat
    let mark: Mark
    let content: Content
    let actions: Actions

    init(
      _ title: String, subtitle: String? = nil, width: CGFloat = 440, mark: Mark = EmptyView(),
      @ViewBuilder content: () -> Content, @ViewBuilder actions: () -> Actions = { EmptyView() }
    ) {
      self.title = title
      self.subtitle = subtitle
      self.width = width
      self.mark = mark
      self.content = content()
      self.actions = actions()
    }

    var body: some View {
      VStack(spacing: 0) {
        SheetHeader(title: title, subtitle: subtitle, mark: mark)

        VStack(alignment: .leading, spacing: Space.lg) { content }
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, Space.xl)
          .padding(.top, Space.xs)
          .padding(.bottom, Space.xl)

        Group(subviews: actions.buttonStyle(BoardButtonStyle())) { buttons in
          if !buttons.isEmpty {
            HStack(spacing: Space.xs) { ForEach(buttons) { $0 } }
              .frame(maxWidth: .infinity, alignment: .trailing)
              .padding(.horizontal, Space.xl)
              .padding(.bottom, Space.xl)
          }
        }
      }
      .font(.desk(.body))
      .foregroundStyle(Palette.text)
      .frame(width: width)
      .background(Palette.panel)
    }
  }

  struct SheetHeader<Mark: View>: View {
    let title: String
    let subtitle: String?
    let mark: Mark
    @Environment(\.dismiss) private var dismiss

    init(title: String, subtitle: String? = nil, mark: Mark = EmptyView()) {
      self.title = title
      self.subtitle = subtitle
      self.mark = mark
    }

    var body: some View {
      HStack(alignment: .top, spacing: Space.md) {
        mark

        VStack(alignment: .leading, spacing: Space.xxs) {
          Text(title)
            .font(.desk(.heading, weight: .semibold))
            .foregroundStyle(Palette.text)
            .accessibilityAddTraits(.isHeader)

          if let subtitle { Text(subtitle).font(.desk(.note)).foregroundStyle(Palette.muted) }
        }
        .frame(minHeight: ControlHeight.regular)

        Spacer(minLength: Space.md)

        Button("Close", systemImage: "xmark") { dismiss() }
          .labelStyle(QuietIconLabel())
          .buttonStyle(QuietButtonStyle())
          .keyboardShortcut(.cancelAction)
          .help("Close")
      }
      .padding(.horizontal, Space.xl)
      .padding(.vertical, Space.md)
      .background { SheetKeys() }
    }
  }

  struct SheetField<Field: View>: View {
    let label: String
    @ViewBuilder let field: Field

    var body: some View {
      VStack(alignment: .leading, spacing: Space.xs) {
        Text(label).font(.desk(.note, weight: .medium)).accessibilityHidden(true)
        field.labelsHidden()
      }
    }
  }

  struct SheetScroll<Content: View>: View {
    var height: CGFloat = 280
    @ViewBuilder let content: Content

    var body: some View {
      ScrollView {
        VStack(alignment: .leading, spacing: Space.md) { content }.frame(maxWidth: .infinity, alignment: .leading)
      }
      .scrollBounceBehavior(.basedOnSize)
      .scrollEdgeFades()
      .frame(maxHeight: height)
      .fixedSize(horizontal: false, vertical: true)
    }
  }

  struct SheetNote: View {
    let text: String
    let problem: String?

    init(_ text: String, problem: String? = nil) {
      self.text = text
      self.problem = problem
    }

    var body: some View {
      Text(problem ?? text)
        .font(.desk(.note))
        .foregroundStyle(problem == nil ? Palette.muted : Palette.red)
        .fixedSize(horizontal: false, vertical: true)
    }
  }

  struct SheetForm: FormStyle {
    func makeBody(configuration: Configuration) -> some View {
      VStack(alignment: .leading, spacing: Space.lg) {
        ForEach(sections: configuration.content) { section in
          VStack(alignment: .leading, spacing: Space.sm) {
            section.header.font(.desk(.note, weight: .medium))
            section.content
            section.footer.font(.desk(.note)).foregroundStyle(Palette.muted)
          }
        }
      }
      .buttonStyle(BoardButtonStyle())
    }
  }
#endif
