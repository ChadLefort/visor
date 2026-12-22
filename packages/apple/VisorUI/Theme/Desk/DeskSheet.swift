#if os(macOS)
  import SwiftUI
  import VisorKit

  struct DeskSheet<Content: View, Actions: View>: View {
    let title: String
    let subtitle: String?
    let width: CGFloat
    let content: Content
    let actions: Actions

    init(
      _ title: String, subtitle: String? = nil, width: CGFloat = 440, @ViewBuilder content: () -> Content,
      @ViewBuilder actions: () -> Actions = { EmptyView() }
    ) {
      self.title = title
      self.subtitle = subtitle
      self.width = width
      self.content = content()
      self.actions = actions()
    }

    var body: some View {
      VStack(spacing: 0) {
        SheetHeader(title: title, subtitle: subtitle)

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
      .font(.system(size: 13.5))
      .foregroundStyle(Palette.text)
      .frame(width: width)
      .background(Palette.panel)
    }
  }

  struct SheetHeader: View {
    let title: String
    var subtitle: String?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
      HStack(alignment: .top, spacing: Space.md) {
        VStack(alignment: .leading, spacing: Space.xxs) {
          Text(title)
            .font(.system(size: 16, weight: .semibold))
            .foregroundStyle(Palette.text)
            .accessibilityAddTraits(.isHeader)

          if let subtitle { Text(subtitle).font(.system(size: 12.5)).foregroundStyle(Palette.muted) }
        }
        .frame(minHeight: 28)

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
        Text(label).font(.system(size: 13, weight: .medium)).accessibilityHidden(true)
        field.labelsHidden()
      }
    }
  }

  struct SheetScroll<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
      ScrollView {
        VStack(alignment: .leading, spacing: Space.md) { content }.frame(maxWidth: .infinity, alignment: .leading)
      }
      .scrollBounceBehavior(.basedOnSize)
      .scrollEdgeFades()
      .frame(maxHeight: 280)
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
        .font(.system(size: 12.5))
        .foregroundStyle(problem == nil ? Palette.muted : Palette.red)
        .fixedSize(horizontal: false, vertical: true)
    }
  }

  struct SheetForm: FormStyle {
    func makeBody(configuration: Configuration) -> some View {
      VStack(alignment: .leading, spacing: Space.lg) {
        ForEach(sections: configuration.content) { section in
          VStack(alignment: .leading, spacing: Space.sm) {
            section.header.font(.system(size: 13, weight: .medium))
            section.content
            section.footer.font(.system(size: 12.5)).foregroundStyle(Palette.muted)
          }
        }
      }
      .buttonStyle(BoardButtonStyle())
    }
  }
#endif
