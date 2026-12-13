plugins {
    id("com.android.application")
}

android {
    namespace = "pk.edu.nutech.scpc"
    compileSdk = 35

    defaultConfig {
        applicationId = "pk.edu.nutech.scpc"
        minSdk = 29
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // signed with the debug key so the APK installs straight away; use your own key for the Play Store
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
