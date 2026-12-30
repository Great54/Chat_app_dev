import {useEffect, useState} from 'react'
import {useAuth} from '../contexts/AuthContext'

// Only navigation choices are remembered. A tour never replaces a user's own choices.
export function useResumeChoice<T extends string>(key:string, options:readonly T[], fallback:T, override?:T) {
  const {user,showWelcomeTour}=useAuth()
  const storageKey='genc:resume:'+user.id+':'+key
  const [value,setValue]=useState<T>(()=>{
    if(override || showWelcomeTour)return override??fallback
    try{
      const saved=localStorage.getItem(storageKey)
      return options.find(option=>option===saved)??fallback
    }catch{return fallback}
  })
  useEffect(()=>{
    if(!showWelcomeTour){
      try{localStorage.setItem(storageKey,value)}catch{/* Storage may be unavailable. */}
    }
  },[storageKey,value,showWelcomeTour])
  return [value,setValue] as const
}
