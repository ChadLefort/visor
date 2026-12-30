#if os(macOS)
  struct Weak<Object: AnyObject> {
    weak var value: Object?
  }
#endif
