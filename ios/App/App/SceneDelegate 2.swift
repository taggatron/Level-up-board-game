import UIKit

// Deliberately empty. SwiftUI owns the window, and a scene delegate implementing
// scene(_:openURLContexts:) would intercept URL delivery from App.swift's .onOpenURL.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {}
