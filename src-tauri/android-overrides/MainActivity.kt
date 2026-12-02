package app.pocket.finance

import android.os.Bundle
import android.view.View
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Keeps POCKET's UI clear of the status bar, navigation/gesture bar, display cutouts and the
 * on-screen keyboard by applying those insets as padding to the content view.
 * Copied over the generated MainActivity by CI after `tauri android init`.
 */
class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // Match the app background so the inset areas blend in, with light system-bar icons.
    window.decorView.setBackgroundColor(0xFF050505.toInt())
    // Android ≤14 draws the bars itself; give them the app colour instead of the theme's purple.
    @Suppress("DEPRECATION")
    window.statusBarColor = 0xFF050505.toInt()
    @Suppress("DEPRECATION")
    window.navigationBarColor = 0xFF050505.toInt()
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = false
      isAppearanceLightNavigationBars = false
    }
    val root = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }
}
