import { lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'

import { AppToast } from './components/common/AppToast'
import { PublicOnlyRoute } from './components/common/PublicOnlyRoute'
import { ProfileProvider } from './context/ProfileContext'

import './styles/globals.css'

function lazyRoute(load, name) {
  return lazy(async () => ({ default: (await load())[name] }))
}

const ProtectedRoute = lazyRoute(() => import('./components/common/ProtectedRoute'), 'ProtectedRoute')
const SignIn = lazyRoute(() => import('./pages/signin/SignIn'), 'SignIn')
const SignUp = lazyRoute(() => import('./pages/signup/SignUp'), 'SignUp')
const WorkExperience = lazyRoute(() => import('./pages/onboarding/WorkExperience'), 'WorkExperience')
const Education = lazyRoute(() => import('./pages/onboarding/Education'), 'Education')
const Location = lazyRoute(() => import('./pages/onboarding/Location'), 'Location')
const Pronunciation = lazyRoute(() => import('./pages/onboarding/Pronunciation'), 'Pronunciation')
const AddMedia = lazyRoute(() => import('./pages/onboarding/AddMedia'), 'AddMedia')
const Home = lazyRoute(() => import('./pages/home/Home'), 'Home')
const Settings = lazyRoute(() => import('./pages/settings/Settings'), 'Settings')
const Profile = lazyRoute(() => import('./pages/profile/Profile'), 'Profile')
const Flicks = lazyRoute(() => import('./pages/flicks/Flicks'), 'Flicks')
const Connections = lazyRoute(() => import('./pages/connections/Connections'), 'Connections')
const Knkt = lazyRoute(() => import('./pages/knkt/Knkt'), 'Knkt')
const PopularTopics = lazyRoute(() => import('./pages/knkt/PopularTopics'), 'PopularTopics')
const Search = lazyRoute(() => import('./pages/search/Search'), 'Search')
const Chat = lazyRoute(() => import('./pages/chat/Chat'), 'Chat')
const ForgotPassword = lazyRoute(() => import('./pages/password/ForgotPassword'), 'ForgotPassword')
const VerifyCode = lazyRoute(() => import('./pages/verification/VerifyCode'), 'VerifyCode')
const ResetPassword = lazy(() => import('./pages/password/ResetPassword'))
const PasswordSuccess = lazy(() => import('./pages/password/PasswordSuccess'))
const LegalPage = lazyRoute(() => import('./pages/legal/LegalPage'), 'LegalPage')
const ContactUs = lazyRoute(() => import('./pages/support/ContactUs'), 'ContactUs')
const VerifyAccount = lazyRoute(() => import('./pages/verification/VerifyAccount'), 'VerifyAccount')
const AccountCreated = lazyRoute(() => import('./pages/signup/AccountCreated'), 'AccountCreated')
const KnktFund = lazyRoute(() => import('./pages/knktfund/KnktFund'), 'KnktFund')

function App() {
  return (
    <BrowserRouter>
      <ProfileProvider>
        <AppToast />
        <Suspense fallback={<div role="status">Loading page…</div>}>
          <Routes>
            <Route element={<PublicOnlyRoute />}>
              <Route path="/" element={<SignIn />} />
              <Route path="/signin" element={<SignIn />} />
            </Route>
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/verify-code" element={<VerifyCode />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/password-success" element={<PasswordSuccess />} />
            <Route path="/privacy" element={<LegalPage type="privacy" />} />
            <Route path="/terms" element={<LegalPage type="terms" />} />
            <Route path="/contact-us" element={<ContactUs />} />
            <Route path="/sign-up" element={<SignUp />} />
            <Route path="/verify-account" element={<VerifyAccount />} />
            <Route path="/account-created" element={<AccountCreated />} />

            <Route element={<ProtectedRoute />}>
              <Route path="/work-experience" element={<WorkExperience />} />
              <Route path="/education" element={<Education />} />
              <Route path="/location" element={<Location />} />
              <Route path="/pronunciation" element={<Pronunciation />} />
              <Route path="/add-media" element={<AddMedia />} />
              <Route path="/home" element={<Home />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/connections" element={<Connections />} />
              <Route path="/search" element={<Search />} />
              <Route path="/chat" element={<Chat />} />
              <Route path="/knkt" element={<Knkt />} />
              <Route path="/knkt/topics" element={<PopularTopics />} />
              <Route path="/edit-profile" element={<Settings editProfile />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/flicks" element={<Flicks />} />
              <Route path="/knktfund" element={<KnktFund />} />
            </Route>
          </Routes>
        </Suspense>
      </ProfileProvider>
    </BrowserRouter>
  )
}

export default App
