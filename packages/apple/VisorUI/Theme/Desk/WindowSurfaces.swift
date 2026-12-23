#if os(macOS)
  import AppKit
  import SwiftUI

  extension View {
    func windowBackdrop() -> some View {
      containerBackground(for: .window) { WindowBackdrop() }
        .toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
    }

    func glassPanel(radius: CGFloat) -> some View {
      modifier(GlassPanel(radius: radius))
    }
  }

  private struct GlassPanel: ViewModifier {
    let radius: CGFloat

    func body(content: Content) -> some View {
      let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)

      content
        .floatingGlass(Palette.panel, in: shape, opaque: true)
        // oxlint-disable-next-line visor/comments -- text fields under a glassEffect draw their placeholder dimmer, even with no glass
        // Keeps the search fields' placeholder as quiet as the system draws it on glass.
        .glassEffect(.identity, in: shape)
        .overlay { shape.strokeBorder(Palette.text.opacity(0.12)) }
    }
  }

  enum GlassBacking {
    case page
    // oxlint-disable-next-line visor/comments -- an NSVisualEffectView blending behind the window draws over the window's own background
    /// The desktop, for a panel beside the page with only the window's flat background under it.
    case desktop
  }

  extension View {
    func floatingGlass(
      _ fill: Color, in shape: some Shape, over backing: GlassBacking = .page, past edges: Edge.Set = [],
      opaque: Bool = false
    ) -> some View {
      modifier(FloatingGlass(fill: fill, shape: shape, backing: backing, edges: edges, opaque: opaque))
    }

    func glassBand(_ fill: Color) -> some View { modifier(GlassBand(fill: fill)) }

    func popoverSurface() -> some View { modifier(PopoverGlass()) }
  }

  private struct FloatingGlass<S: Shape>: ViewModifier {
    let fill: Color
    let shape: S
    let backing: GlassBacking
    // oxlint-disable-next-line visor/comments -- Liquid Glass lights every edge of its shape
    /// Edges the glass runs past, where the caller's clip cuts off the light along its rim.
    let edges: Edge.Set
    let opaque: Bool
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceTransparency) private var plain

    func body(content: Content) -> some View {
      let look = WindowLook.shared
      let level = GlassLook.shared.level.drawn(plain: plain)
      let solid = opaque || plain ? 1 : look.opacity

      content
        .environment(\.onGlass, level != .solid)
        .background(level == .solid ? fill.opacity(solid) : .clear, in: shape)
        .background {
          if level != .solid {
            ZStack {
              if backing == .desktop { BehindWindowBlur().clipShape(shape) }

              if scheme == .dark { shape.fill(.black.opacity(GlassLevel.shade)) }

              shape.fill(fill.opacity(level.wash))

              Color.clear.glassEffect(level.panel, in: shape)
            }
            .padding(edges, -Space.xl)
          }
        }
    }
  }

  // oxlint-disable-next-line visor/comments -- NSPopover draws its own glass
  /// The system draws a popover's glass, so this only washes it. The fills reach into the safe area, under the arrow.
  private struct PopoverGlass: ViewModifier {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceTransparency) private var plain

    func body(content: Content) -> some View {
      let level = GlassLook.shared.level.drawn(plain: plain)

      content
        .environment(\.onGlass, level != .solid)
        .background(PopoverSurface.fill.opacity(level.wash))
        .background(.black.opacity(level != .solid && scheme == .dark ? GlassLevel.shade : 0))
    }
  }

  private struct GlassBand: ViewModifier {
    let fill: Color
    @Environment(\.onGlass) private var onGlass

    func body(content: Content) -> some View {
      content.background(fill.opacity(onGlass ? GlassLook.shared.level.wash : 1))
    }
  }

  extension View {
    func windowSurface(_ solid: Color, in shape: some Shape) -> some View {
      modifier(WindowSurface(solid: solid, shape: shape))
    }
  }

  private struct WindowSurface<S: Shape>: ViewModifier {
    let solid: Color
    let shape: S
    @Environment(\.accessibilityReduceTransparency) private var plain

    func body(content: Content) -> some View {
      content.background(solid.opacity(plain ? 1 : WindowLook.shared.opacity), in: shape)
    }
  }

  struct WindowBackdrop: View {
    @Environment(\.accessibilityReduceTransparency) private var plain

    var body: some View {
      let opacity = plain ? 1 : WindowLook.shared.opacity

      ZStack {
        if opacity < 1 { BehindWindowBlur() }

        Palette.bg.opacity(opacity)
      }
    }
  }

  private struct BehindWindowBlur: NSViewRepresentable {
    func makeNSView(context: Context) -> NSVisualEffectView {
      let view = NSVisualEffectView()

      view.blendingMode = .behindWindow
      view.material = .underWindowBackground
      view.state = .active

      #if DEBUG
        WindowPicture.cover(view)
      #endif

      return view
    }

    func updateNSView(_ view: NSVisualEffectView, context: Context) {}
  }
#endif
