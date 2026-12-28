import SwiftUI
import UIKit
import WebKit
import Capacitor

final class GameBridgeViewController: CAPBridgeViewController {
    override var prefersStatusBarHidden: Bool { true }

    override var preferredStatusBarUpdateAnimation: UIStatusBarAnimation { .fade }

    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { [.bottom, .top] }

    override func setScreenOrientationDefaults() {
        super.setScreenOrientationDefaults()
        if UIDevice.current.userInterfaceIdiom == .pad,
           !supportedOrientations.contains(UIInterfaceOrientation.portraitUpsideDown.rawValue) {
            supportedOrientations.append(UIInterfaceOrientation.portraitUpsideDown.rawValue)
        }
    }

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        let slateNavy = UIColor(red: 26.0 / 255.0, green: 37.0 / 255.0, blue: 47.0 / 255.0, alpha: 1.0)
        view.backgroundColor = slateNavy
        if let webView = webView {
            webView.isOpaque = true
            webView.backgroundColor = slateNavy
            webView.underPageBackgroundColor = slateNavy
            webView.scrollView.backgroundColor = slateNavy
            webView.scrollView.bounces = false
            webView.scrollView.alwaysBounceVertical = false
            webView.scrollView.alwaysBounceHorizontal = false
            webView.scrollView.contentInsetAdjustmentBehavior = .never
            webView.allowsBackForwardNavigationGestures = false
        }
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        GameBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
