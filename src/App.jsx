import { lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'

import { ForgotPassword } from './pages/password/ForgotPassword'
import { VerifyCode } from './pages/verification/VerifyCode'
import ResetPassword from './pages/password/ResetPassword'
import PasswordSuccess from './pages/password/PasswordSuccess'
import { LegalPage } from './pages/legal/LegalPage'
import { ContactUs } from './pages/support/ContactUs'
import { VerifyAccount } from './pages/verification/VerifyAccount'
import { AccountCreated } from './pages/signup/AccountCreated'
import { KnktFund } from './pages/knktfund/KnktFund'
import { AppToast } from './components/common/AppToast'
import { ProtectedRoute } from './components/common/ProtectedRoute'
import { PublicOnlyRoute } from './components/common/PublicOnlyRoute'
import { ProfileProvider } from './context/ProfileContext'

import './styles/globals.css'

function lazyRoute(load, name) {
  return lazy(async () => ({ default: (await load())[name] }))
}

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
